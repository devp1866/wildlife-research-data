// eslint-disable-next-line @typescript-eslint/no-var-requires
const archiverPkg = require('archiver');
import { Writable } from 'stream';
import { supabase } from '../db/supabase';
import { escapeCsvCell } from '../utils/security';
import {
  isSpeciesSensitive,
  loadProjectPrivacyContext,
  redactCameraLocationForContext,
  redactPointForContext,
} from './location-privacy.service';
import { formatIsoWithOffset, resolveEffectiveTimezone } from '../utils/time';

export interface CamtrapDpExportOptions {
  userId?: string;
  userRole?: string;
}

const escapeCsv = escapeCsvCell;

/**
 * Generates an official TDWG Camtrap DP 1.0 (Camera Trap Data Package) ZIP archive
 * and streams it directly to the writable response destination.
 */
export async function streamCamtrapDpPackage(
  projectId: string,
  destination: Writable,
  options: CamtrapDpExportOptions = {}
): Promise<void> {
  const privacyCtx = await loadProjectPrivacyContext(options.userId, projectId, options.userRole);

  // 1. Fetch Project Details
  const { data: project, error: projErr } = await supabase
    .from('projects')
    .select('id, name, description, created_at, org_id, timezone')
    .eq('id', projectId)
    .single();

  if (projErr || !project) {
    throw new Error('Project not found');
  }

  const projectTimezone = resolveEffectiveTimezone((project as { timezone?: string | null }).timezone);

  // 2. Fetch Cameras (Deployments)
  const { data: cameras } = await supabase
    .from('cameras')
    .select('id, name, location, install_date, created_at, timezone')
    .eq('project_id', projectId);

  // 3. Fetch Sightings (Media & Observations)
  const { data: sightings } = await supabase
    .from('sightings')
    .select(`
      id,
      camera_id,
      folder_id,
      species_id,
      s3_object_key,
      location,
      location_source,
      timestamp,
      metadata,
      status,
      notes,
      verified_at,
      created_at,
      species ( id, common_name, scientific_name, conservation_status, is_sensitive )
    `)
    .eq('project_id', projectId)
    .order('timestamp', { ascending: true });

  const safeSightings = sightings || [];
  const safeCameras = cameras || [];

  // Identify cameras that have recorded sensitive species sightings
  const sensitiveCameraIds = new Set<string>();
  for (const s of safeSightings) {
    const sp = s.species as { id?: string; conservation_status?: string | null; is_sensitive?: boolean | null } | null;
    if (s.camera_id && isSpeciesSensitive({ ...sp, id: sp?.id || s.species_id }, privacyCtx.overrides)) {
      sensitiveCameraIds.add(s.camera_id);
    }
  }

  // Build Camera deployments lookup (redacting stations hosting sensitive species for restricted roles)
  const cameraMap = new Map<string, { lat: number | null; lng: number | null; name: string; isObfuscated: boolean; timezone: string }>();
  for (const cam of safeCameras) {
    const redactedCam = redactCameraLocationForContext(
      cam.location,
      cam.id,
      sensitiveCameraIds,
      privacyCtx
    );
    const camTz = resolveEffectiveTimezone((cam as { timezone?: string | null }).timezone, projectTimezone);
    cameraMap.set(cam.id, {
      lat: redactedCam.lat,
      lng: redactedCam.lng,
      name: cam.name,
      isObfuscated: redactedCam.isObfuscated,
      timezone: camTz,
    });
  }

  // ── Build Deployments CSV ──
  const deploymentsHeader = [
    'deploymentID',
    'cameraID',
    'locationName',
    'latitude',
    'longitude',
    'deploymentStart',
    'deploymentEnd',
    'cameraModel',
    'cameraStatus',
  ].join(',');

  const deploymentRows: string[] = [];
  for (const cam of safeCameras) {
    const loc = cameraMap.get(cam.id);
    deploymentRows.push([
      escapeCsv(cam.id),
      escapeCsv(cam.name),
      escapeCsv(cam.name),
      loc?.lat != null ? loc.lat.toFixed(6) : '',
      loc?.lng != null ? loc.lng.toFixed(6) : '',
      formatIsoWithOffset(cam.install_date || cam.created_at, loc?.timezone || projectTimezone),
      formatIsoWithOffset(new Date(), loc?.timezone || projectTimezone),
      'Reconyx / Bushnell Camera Trap',
      'active',
    ].join(','));
  }
  const deploymentsCsv = [deploymentsHeader, ...deploymentRows].join('\n');

  // ── Build Media CSV & Observations CSV ──
  const mediaHeader = [
    'mediaID',
    'deploymentID',
    'sequenceID',
    'captureMethod',
    'timestamp',
    'filePath',
    'filePublic',
    'fileName',
    'fileMediatype',
  ].join(',');

  const observationsHeader = [
    'observationID',
    'deploymentID',
    'sequenceID',
    'mediaID',
    'timestamp',
    'observationType',
    'scientificName',
    'vernacularName',
    'taxonRank',
    'count',
    'classificationMethod',
    'classifiedBy',
    'classificationTimestamp',
    'classificationConfidence',
    'isIndependent',
    'iucnStatus',
    'isObfuscatedLocation',
    'latitude',
    'longitude',
  ].join(',');

  const mediaRows: string[] = [];
  const observationRows: string[] = [];

  for (const s of safeSightings) {
    const meta = (s.metadata as Record<string, unknown>) || {};
    const seq = (meta.sequence as Record<string, unknown>) || {};
    const cls = (meta.classification as Record<string, unknown>) || {};
    const det = (meta.detection as Record<string, unknown>) || {};
    const ha = (meta.human_activity as Record<string, unknown>) || {};
    const sp = s.species as { id?: string; common_name?: string; scientific_name?: string; conservation_status?: string | null; is_sensitive?: boolean | null } | null;

    const sequenceId = seq.sequence_id ? String(seq.sequence_id) : `seq_${s.id.slice(0, 8)}`;
    const rowTimezone = s.camera_id && cameraMap.has(s.camera_id)
      ? cameraMap.get(s.camera_id)!.timezone
      : resolveEffectiveTimezone(
          (meta.capture_time as { timezone?: string } | undefined)?.timezone,
          projectTimezone
        );
    const captureTime = formatIsoWithOffset(s.timestamp || s.created_at, rowTimezone);
    const fileName = (meta.original_filename as string) || (s.s3_object_key ? s.s3_object_key.split('/').pop() : `${s.id}.jpg`);

    // Coordinate resolution with centralized HMAC anti-poaching obfuscation
    let lat: number | null = null;
    let lng: number | null = null;
    let isObfuscated = false;

    const spWithId = { ...sp, id: sp?.id || s.species_id };
    if (s.location) {
      const redacted = redactPointForContext(s.location, s.camera_id, spWithId, privacyCtx);
      lat = redacted.lat;
      lng = redacted.lng;
      isObfuscated = redacted.isObfuscated;
    } else if (s.camera_id && cameraMap.has(s.camera_id)) {
      const camLoc = cameraMap.get(s.camera_id)!;
      lat = camLoc.lat;
      lng = camLoc.lng;
      isObfuscated = camLoc.isObfuscated;
    }

    // Media row
    mediaRows.push([
      escapeCsv(s.id),
      escapeCsv(s.camera_id || 'unassigned'),
      escapeCsv(sequenceId),
      'activityDetection',
      escapeCsv(captureTime),
      escapeCsv(s.s3_object_key || ''),
      'true',
      escapeCsv(fileName),
      'image/jpeg',
    ].join(','));

    // Observation classification
    let obsType = 'animal';
    if (s.status === 'empty') {
      obsType = 'blank';
    } else if (ha.detected) {
      obsType = ha.type === 'vehicle' ? 'vehicle' : 'human';
    }

    const scientificName = obsType === 'animal'
      ? (sp?.scientific_name || cls.species || 'Unidentified')
      : obsType === 'blank' ? '' : 'Homo sapiens';

    const commonName = obsType === 'animal'
      ? (sp?.common_name || cls.species || 'Wildlife')
      : obsType === 'blank' ? 'Empty Frame' : 'Human Activity';

    const boxes = (det.boxes as unknown[]) || [];
    const count = boxes.length > 0 ? boxes.length : 1;
    const isIndependent = seq.is_independent !== undefined ? Boolean(seq.is_independent) : true;
    const conf = cls.confidence != null ? Number(cls.confidence).toFixed(2) : (det.max_confidence ? Number(det.max_confidence).toFixed(2) : '1.00');

    const modelProv = meta.model_provenance as
      | { detector?: { name?: string; version?: string }; classifier?: { name?: string; version?: string } }
      | undefined;
    const classifiedBy =
      s.status === 'verified'
        ? (meta.verified_by_name ? String(meta.verified_by_name) : 'human-reviewer')
        : modelProv
          ? `${modelProv.detector?.name || 'MegaDetector'} ${modelProv.detector?.version || ''} + ${modelProv.classifier?.name || 'SpeciesNet'} ${modelProv.classifier?.version || ''}`.trim()
          : 'machine';
    const classificationTimestamp = formatIsoWithOffset(
      (s as { verified_at?: string | null }).verified_at ||
        (meta.classified_at as string | undefined) ||
        s.timestamp ||
        s.created_at,
      rowTimezone
    );

    observationRows.push([
      escapeCsv(s.id),
      escapeCsv(s.camera_id || 'unassigned'),
      escapeCsv(sequenceId),
      escapeCsv(s.id),
      escapeCsv(captureTime),
      escapeCsv(obsType),
      escapeCsv(scientificName),
      escapeCsv(commonName),
      'species',
      escapeCsv(count),
      s.status === 'verified' ? 'human' : 'machine',
      escapeCsv(classifiedBy),
      escapeCsv(classificationTimestamp),
      escapeCsv(conf),
      escapeCsv(isIndependent),
      escapeCsv(sp?.conservation_status || ''),
      escapeCsv(isObfuscated),
      lat != null ? lat.toFixed(6) : '',
      lng != null ? lng.toFixed(6) : '',
    ].join(','));
  }

  const mediaCsv = [mediaHeader, ...mediaRows].join('\n');
  const observationsCsv = [observationsHeader, ...observationRows].join('\n');

  // ── Build datapackage.json ──
  const datapackageJson = {
    profile: 'https://raw.githubusercontent.com/tdwg/camtrap-dp/1.0/camtrap-dp-profile.json',
    name: project.name.toLowerCase().replace(/[^a-z0-9_-]/g, '-'),
    id: project.id,
    title: project.name,
    description: project.description || `Camera trap research dataset for ${project.name}`,
    created: new Date().toISOString(),
    licenses: [
      {
        name: 'CC-BY-4.0',
        path: 'https://creativecommons.org/licenses/by/4.0/',
        title: 'Creative Commons Attribution 4.0 International',
      },
    ],
    sources: [
      {
        title: 'Wildlife Research Data Platform',
        path: 'https://wildlife-research.org',
      },
    ],
    resources: [
      {
        name: 'deployments',
        path: 'deployments.csv',
        profile: 'tabular-data-resource',
        format: 'csv',
        mediatype: 'text/csv',
        encoding: 'utf-8',
        schema: {
          fields: [
            { name: 'deploymentID', type: 'string' },
            { name: 'cameraID', type: 'string' },
            { name: 'locationName', type: 'string' },
            { name: 'latitude', type: 'number' },
            { name: 'longitude', type: 'number' },
            { name: 'deploymentStart', type: 'datetime' },
            { name: 'deploymentEnd', type: 'datetime' },
            { name: 'cameraModel', type: 'string' },
            { name: 'cameraStatus', type: 'string' },
          ],
        },
      },
      {
        name: 'media',
        path: 'media.csv',
        profile: 'tabular-data-resource',
        format: 'csv',
        mediatype: 'text/csv',
        encoding: 'utf-8',
        schema: {
          fields: [
            { name: 'mediaID', type: 'string' },
            { name: 'deploymentID', type: 'string' },
            { name: 'sequenceID', type: 'string' },
            { name: 'captureMethod', type: 'string' },
            { name: 'timestamp', type: 'datetime' },
            { name: 'filePath', type: 'string' },
            { name: 'filePublic', type: 'boolean' },
            { name: 'fileName', type: 'string' },
            { name: 'fileMediatype', type: 'string' },
          ],
        },
      },
      {
        name: 'observations',
        path: 'observations.csv',
        profile: 'tabular-data-resource',
        format: 'csv',
        mediatype: 'text/csv',
        encoding: 'utf-8',
        schema: {
          fields: [
            { name: 'observationID', type: 'string' },
            { name: 'deploymentID', type: 'string' },
            { name: 'sequenceID', type: 'string' },
            { name: 'mediaID', type: 'string' },
            { name: 'timestamp', type: 'datetime' },
            { name: 'observationType', type: 'string' },
            { name: 'scientificName', type: 'string' },
            { name: 'vernacularName', type: 'string' },
            { name: 'taxonRank', type: 'string' },
            { name: 'count', type: 'integer' },
            { name: 'classificationMethod', type: 'string' },
            { name: 'classifiedBy', type: 'string' },
            { name: 'classificationTimestamp', type: 'datetime' },
            { name: 'classificationConfidence', type: 'number' },
            { name: 'isIndependent', type: 'boolean' },
            { name: 'iucnStatus', type: 'string' },
            { name: 'isObfuscatedLocation', type: 'boolean' },
            { name: 'latitude', type: 'number' },
            { name: 'longitude', type: 'number' },
          ],
        },
      },
    ],
  };

  // ── Stream ZIP archive ──
  const archive = archiverPkg.ZipArchive
    ? new archiverPkg.ZipArchive({ zlib: { level: 9 } })
    : typeof archiverPkg === 'function'
    ? archiverPkg('zip', { zlib: { level: 9 } })
    : new (archiverPkg.default?.ZipArchive || archiverPkg.default)({ zlib: { level: 9 } });

  archive.on('error', (err: any) => {
    throw err;
  });

  archive.pipe(destination);

  archive.append(JSON.stringify(datapackageJson, null, 2), { name: 'datapackage.json' });
  archive.append(deploymentsCsv, { name: 'deployments.csv' });
  archive.append(mediaCsv, { name: 'media.csv' });
  archive.append(observationsCsv, { name: 'observations.csv' });

  await archive.finalize();
}
