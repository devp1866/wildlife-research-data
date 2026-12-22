import { logger } from '../utils/logger';
/**
 * location-privacy.service.ts
 *
 * Single authoritative module responsible for sensitive-species coordinate
 * redaction across API responses, map endpoints, exports, and certificates.
 *
 * Uses keyed HMAC-SHA256 (env OBFUSCATION_SECRET, >= 32 bytes) to derive a
 * deterministic angle and radius within a configurable ring (default 2–5 km)
 * so the same sighting/camera consistently maps to the same fuzzed location
 * without allowing reversal from the public entity ID.
 */

import crypto from 'crypto';
import { supabase } from '../db/supabase';
import { parseWkbPoint } from '../utils/geo';
import { resolveAllPermissions, resolvePermissionFast } from './permission.service';

export const PRECISE_LOCATION_PERMISSION = 'view_precise_location' as const;

const EARTH_RADIUS_M = 6_371_008.8;
const DEFAULT_MIN_RADIUS_M = 2000;
const DEFAULT_MAX_RADIUS_M = 5000;
const DEFAULT_GRID_DEG = 0.05;
const MIN_SECRET_BYTES = 32;
const SENSITIVE_STATUSES = new Set(['CR', 'EN', 'VU']);
const UNKNOWN_STATUSES = new Set(['', 'DD', 'NE']);

/**
 * Mirror of public.sensitive_taxa (migration 20260101002500).
 * Species whose scientific_name begins with one of these genera are always
 * treated as sensitive even if conservation_status is NULL/DD/NE or enrichment failed.
 */
export const SENSITIVE_GENERA = new Set<string>([
  'panthera',
  'acinonyx',
  'diceros',
  'ceratotherium',
  'rhinoceros',
  'dicerorhinus',
  'elephas',
  'loxodonta',
  'manis',
  'phataginus',
  'smutsia',
  'gorilla',
  'pan',
  'pongo',
]);

/**
 * Controls fail-closed redaction for species with conservation_status NULL, DD, or NE.
 * Defaults to true unless SENSITIVE_WHEN_STATUS_UNKNOWN is explicitly set to false/0/off/no.
 */
export function isSensitiveWhenStatusUnknown(): boolean {
  const raw = (process.env.SENSITIVE_WHEN_STATUS_UNKNOWN ?? 'true').trim().toLowerCase();
  if (raw === 'false' || raw === '0' || raw === 'off' || raw === 'no') {
    return false;
  }
  return true;
}

export function isSpeciesNameInSensitiveGenus(scientificName?: string | null): boolean {
  const trimmed = String(scientificName || '').trim();
  if (!trimmed) return false;
  const firstWord = trimmed.split(/\s+/)[0].toLowerCase();
  return SENSITIVE_GENERA.has(firstWord);
}

/**
 * Determines whether `species.is_sensitive = true` should be PERSISTED to the DB.
 * Returns true ONLY for CR/EN/VU or curated sensitive genera — NEVER solely for
 * unknown statuses (NULL/DD/NE), so later enrichment to LC/NT automatically clears redaction.
 */
export function shouldPersistSpeciesSensitive(
  species: SpeciesSensitivityInput | null | undefined
): boolean {
  if (!species) return false;
  const status = String(species.conservation_status || '').trim().toUpperCase();
  if (SENSITIVE_STATUSES.has(status)) {
    return true;
  }
  if (isSpeciesNameInSensitiveGenus(species.scientific_name)) {
    return true;
  }
  return false;
}

export interface SensitiveSpeciesOverrides {
  include_species_ids: string[];
  exclude_species_ids: string[];
}

export interface SpeciesSensitivityInput {
  id?: string | null;
  common_name?: string | null;
  scientific_name?: string | null;
  conservation_status?: string | null;
  is_sensitive?: boolean | null;
}

export interface ProjectPrivacyContext {
  projectId: string;
  canViewPreciseLocation: boolean;
  overrides: SensitiveSpeciesOverrides;
  minRadiusM: number;
  maxRadiusM: number;
  gridDeg?: number;
}

export interface FuzzOptions {
  secret?: string;
  minRadiusM?: number;
  maxRadiusM?: number;
}

export interface RedactedLocationResult {
  location: { type: 'Point'; coordinates: [number, number] } | null;
  lat: number | null;
  lng: number | null;
  isObfuscated: boolean;
  uncertaintyMeters: number | null;
}

export interface GeoBoundingBox {
  min_lat: number;
  max_lat: number;
  min_lng: number;
  max_lng: number;
}

let ephemeralDevSecret: string | null = null;
let warnedDevSecret = false;

function parseRadiusConfig(): { minRadiusM: number; maxRadiusM: number } {
  const rawMin = process.env.OBFUSCATION_MIN_RADIUS_M;
  const rawMax = process.env.OBFUSCATION_MAX_RADIUS_M;

  const minRadiusM = rawMin !== undefined && rawMin !== '' ? Number(rawMin) : DEFAULT_MIN_RADIUS_M;
  const maxRadiusM = rawMax !== undefined && rawMax !== '' ? Number(rawMax) : DEFAULT_MAX_RADIUS_M;

  if (
    !Number.isFinite(minRadiusM) ||
    !Number.isFinite(maxRadiusM) ||
    minRadiusM < 100 ||
    maxRadiusM > 50_000 ||
    minRadiusM > maxRadiusM
  ) {
    throw new Error(
      'Invalid OBFUSCATION_MIN_RADIUS_M / OBFUSCATION_MAX_RADIUS_M configuration (expected 100 <= min <= max <= 50000).'
    );
  }

  return { minRadiusM, maxRadiusM };
}

function parseGridDegConfig(): number {
  const raw = process.env.OBFUSCATION_GRID_DEG;
  const gridDeg = raw !== undefined && raw !== '' ? Number(raw) : DEFAULT_GRID_DEG;
  if (!Number.isFinite(gridDeg) || gridDeg < 0.005 || gridDeg > 1.0) {
    throw new Error(
      'Invalid OBFUSCATION_GRID_DEG configuration (expected finite number between 0.005 and 1.0).'
    );
  }
  return gridDeg;
}

/**
 * Validates obfuscation configuration at startup.
 * In production, refuses to start unless OBFUSCATION_SECRET is set and >= 32 bytes.
 */
export function assertObfuscationConfig(): void {
  parseRadiusConfig();
  parseGridDegConfig();
  const isProd = process.env.NODE_ENV === 'production';
  const secret = process.env.OBFUSCATION_SECRET || '';
  if (isProd) {
    if (Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
      throw new Error(
        `OBFUSCATION_SECRET must be configured with at least ${MIN_SECRET_BYTES} bytes in production.`
      );
    }
  } else if (Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
    getObfuscationSecret();
  }
}

export function getObfuscationSecret(): string {
  const envSecret = process.env.OBFUSCATION_SECRET || '';
  if (Buffer.byteLength(envSecret, 'utf8') >= MIN_SECRET_BYTES) {
    return envSecret;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(
      `OBFUSCATION_SECRET must be configured with at least ${MIN_SECRET_BYTES} bytes in production.`
    );
  }

  if (!ephemeralDevSecret) {
    ephemeralDevSecret = crypto.randomBytes(32).toString('hex');
    if (!warnedDevSecret) {
      warnedDevSecret = true;
      logger.warn(
        '[LocationPrivacy] OBFUSCATION_SECRET not set (or <32 bytes); generated ephemeral CSPRNG secret for this non-production process.'
      );
    }
  }
  return ephemeralDevSecret;
}

/**
 * Computes great-circle distance in meters using the Haversine formula.
 */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dPhi = toRad(lat2 - lat1);
  const dLambda = toRad(lng2 - lng1);

  const a =
    Math.sin(dPhi / 2) * Math.sin(dPhi / 2) +
    Math.cos(phi1) * Math.cos(phi2) * Math.sin(dLambda / 2) * Math.sin(dLambda / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * Deterministically displaces (lat, lng) into an annulus [minRadiusM, maxRadiusM]
 * using HMAC-SHA256 keyed with OBFUSCATION_SECRET (or explicit test secret).
 *
 * Uses uniform-area ring sampling and spherical destination-point projection.
 */
export function fuzzCoordinates(
  lat: number,
  lng: number,
  entityId: string,
  options: FuzzOptions = {}
): [number, number] {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error('Invalid coordinates passed to fuzzCoordinates');
  }
  if (!entityId) {
    throw new Error('entityId is required for deterministic fuzzing');
  }

  const configured = parseRadiusConfig();
  const minR = options.minRadiusM ?? configured.minRadiusM;
  const maxR = options.maxRadiusM ?? configured.maxRadiusM;
  if (!Number.isFinite(minR) || !Number.isFinite(maxR) || minR < 0 || maxR < minR) {
    throw new Error('Invalid fuzz radius range');
  }

  const secret = options.secret !== undefined ? options.secret : getObfuscationSecret();
  if (Buffer.byteLength(secret, 'utf8') < MIN_SECRET_BYTES) {
    throw new Error(`Obfuscation secret must be at least ${MIN_SECRET_BYTES} bytes`);
  }

  const digest = crypto.createHmac('sha256', secret).update(entityId, 'utf8').digest();
  const uAngle = digest.readUInt32BE(0) / 0x100000000;
  const uRadius = digest.readUInt32BE(4) / 0x100000000;

  const bearing = uAngle * 2 * Math.PI;
  // Tiny safety margin so 6-decimal rounding (~0.11m) stays strictly inside [minR, maxR]
  const safeMin = maxR - minR > 4 ? minR + 1 : minR;
  const safeMax = maxR - minR > 4 ? maxR - 1 : maxR;
  const radiusM = Math.sqrt(safeMin * safeMin + uRadius * (safeMax * safeMax - safeMin * safeMin));

  const angularDistance = radiusM / EARTH_RADIUS_M;
  const phi1 = (lat * Math.PI) / 180;
  const lambda1 = (lng * Math.PI) / 180;

  const sinPhi1 = Math.sin(phi1);
  const cosPhi1 = Math.cos(phi1);
  const sinD = Math.sin(angularDistance);
  const cosD = Math.cos(angularDistance);

  const sinPhi2 = Math.max(-1, Math.min(1, sinPhi1 * cosD + cosPhi1 * sinD * Math.cos(bearing)));
  const phi2 = Math.asin(sinPhi2);
  const lambda2 =
    lambda1 + Math.atan2(Math.sin(bearing) * sinD * cosPhi1, cosD - sinPhi1 * sinPhi2);

  let outLat = (phi2 * 180) / Math.PI;
  let outLng = (lambda2 * 180) / Math.PI;

  // Normalize longitude to [-180, 180]
  outLng = ((((outLng + 180) % 360) + 360) % 360) - 180;
  outLat = Math.max(-90, Math.min(90, outLat));

  return [Number(outLat.toFixed(6)), Number(outLng.toFixed(6))];
}

/**
 * Parses and normalizes project sensitive_species_overrides JSONB safely.
 */
export function normalizeSensitiveOverrides(raw: unknown): SensitiveSpeciesOverrides {
  if (!raw || typeof raw !== 'object') {
    return { include_species_ids: [], exclude_species_ids: [] };
  }
  const obj = raw as Record<string, unknown>;
  const include = Array.isArray(obj.include_species_ids)
    ? obj.include_species_ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  const exclude = Array.isArray(obj.exclude_species_ids)
    ? obj.exclude_species_ids.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];
  return {
    include_species_ids: Array.from(new Set(include)),
    exclude_species_ids: Array.from(new Set(exclude)),
  };
}

/**
 * Data-driven sensitivity check using species.is_sensitive, CR/EN/VU status,
 * curated poaching-targeted genera (SENSITIVE_GENERA), fail-closed unknown
 * status handling (SENSITIVE_WHEN_STATUS_UNKNOWN, default true), and
 * per-project overrides.
 */
export function isSpeciesSensitive(
  species: SpeciesSensitivityInput | null | undefined,
  overrides?: SensitiveSpeciesOverrides | null
): boolean {
  const speciesId = species?.id || null;
  if (speciesId && overrides?.exclude_species_ids?.includes(speciesId)) {
    return false;
  }
  if (speciesId && overrides?.include_species_ids?.includes(speciesId)) {
    return true;
  }
  if (species?.is_sensitive === true) {
    return true;
  }
  const status = String(species?.conservation_status ?? '').trim().toUpperCase();
  if (SENSITIVE_STATUSES.has(status)) {
    return true;
  }
  if (isSpeciesNameInSensitiveGenus(species?.scientific_name)) {
    return true;
  }
  if (UNKNOWN_STATUSES.has(status)) {
    return isSensitiveWhenStatusUnknown();
  }
  return false;
}

/**
 * Normalizes PostGIS WKB hex string or GeoJSON Point into a GeoJSON Point object.
 */
export function parseLocationPoint(
  raw: unknown
): { type: 'Point'; coordinates: [number, number] } | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    return parseWkbPoint(raw);
  }
  if (typeof raw === 'object') {
    const obj = raw as { type?: string; coordinates?: unknown };
    if (
      Array.isArray(obj.coordinates) &&
      obj.coordinates.length >= 2 &&
      typeof obj.coordinates[0] === 'number' &&
      typeof obj.coordinates[1] === 'number' &&
      Number.isFinite(obj.coordinates[0]) &&
      Number.isFinite(obj.coordinates[1])
    ) {
      return {
        type: 'Point',
        coordinates: [obj.coordinates[0], obj.coordinates[1]],
      };
    }
  }
  return null;
}

/**
 * Loads the caller's effective `view_precise_location` permission and the project's
 * sensitive species override list.
 */
export async function loadProjectPrivacyContext(
  userId: string | undefined,
  projectId: string,
  fallbackRole?: string
): Promise<ProjectPrivacyContext> {
  const { minRadiusM, maxRadiusM } = parseRadiusConfig();
  const gridDeg = parseGridDegConfig();

  const [permData, projectRes] = await Promise.all([
    userId ? resolveAllPermissions(userId, projectId) : Promise.resolve(null),
    supabase
      .from('projects')
      .select('sensitive_species_overrides')
      .eq('id', projectId)
      .maybeSingle(),
  ]);

  let canViewPreciseLocation = false;
  if (permData) {
    canViewPreciseLocation = resolvePermissionFast(
      permData.role,
      permData.overridesMap,
      PRECISE_LOCATION_PERMISSION
    );
  } else if (fallbackRole) {
    canViewPreciseLocation = resolvePermissionFast(fallbackRole, {}, PRECISE_LOCATION_PERMISSION);
  }

  return {
    projectId,
    canViewPreciseLocation,
    overrides: normalizeSensitiveOverrides(projectRes.data?.sensitive_species_overrides),
    minRadiusM,
    maxRadiusM,
    gridDeg,
  };
}

/**
 * Derives a secret, deterministic per-project grid origin offset in [0, gridDeg)
 * using HMAC-SHA256 keyed with OBFUSCATION_SECRET over `grid-offset:<projectId>`
 * so camera-less cell boundaries are never public multiples of gridDeg.
 */
export function deriveGridOffset(
  projectId: string,
  gridDeg: number,
  secret?: string
): [number, number] {
  if (!projectId || !projectId.trim()) {
    throw new Error('projectId is required to derive a per-project grid offset');
  }
  const key = secret !== undefined ? secret : getObfuscationSecret();
  if (Buffer.byteLength(key, 'utf8') < MIN_SECRET_BYTES) {
    throw new Error(`Obfuscation secret must be at least ${MIN_SECRET_BYTES} bytes`);
  }
  const digest = crypto
    .createHmac('sha256', key)
    .update(`grid-offset:${projectId.trim()}`, 'utf8')
    .digest();
  const offsetLat = (digest.readUInt32BE(0) / 0x100000000) * gridDeg;
  const offsetLng = (digest.readUInt32BE(4) / 0x100000000) * gridDeg;
  return [offsetLat, offsetLng];
}

/**
 * Computes a stable per-place HMAC seed so multiple sightings at the same
 * camera or within the same secret-offset coarse grid cell share one offset
 * vector, defeating N-sample centroid/averaging attacks even under GPS jitter.
 */
export function getPlaceFuzzSeed(
  lat: number,
  lng: number,
  cameraId?: string | null,
  gridDeg?: number,
  projectId?: string | null,
  secret?: string
): string {
  if (cameraId && cameraId.trim().length > 0) {
    return `place:${cameraId.trim()}`;
  }
  const g = gridDeg ?? parseGridDegConfig();
  const [offsetLat, offsetLng] = deriveGridOffset(projectId || '', g, secret);
  const cellLat = Math.floor((lat - offsetLat) / g);
  const cellLng = Math.floor((lng - offsetLng) / g);
  return `cell:${cellLat},${cellLng}`;
}

/**
 * Redacts a raw point coordinate using a stable per-place seed (camera_id when
 * present, otherwise secret-offset coarse grid cell `cell:<i>,<j>`) if the caller
 * lacks `view_precise_location` AND the associated species is sensitive.
 */
export function redactPointForContext(
  rawLocation: unknown,
  cameraId: string | null | undefined,
  species: SpeciesSensitivityInput | null | undefined,
  ctx: ProjectPrivacyContext
): RedactedLocationResult {
  const parsed = parseLocationPoint(rawLocation);
  if (!parsed) {
    return {
      location: null,
      lat: null,
      lng: null,
      isObfuscated: false,
      uncertaintyMeters: null,
    };
  }

  const [lng, lat] = parsed.coordinates;
  if (!ctx.canViewPreciseLocation && isSpeciesSensitive(species, ctx.overrides)) {
    const seed = getPlaceFuzzSeed(lat, lng, cameraId, ctx.gridDeg, ctx.projectId);
    const [fuzzedLat, fuzzedLng] = fuzzCoordinates(lat, lng, seed, {
      minRadiusM: ctx.minRadiusM,
      maxRadiusM: ctx.maxRadiusM,
    });
    return {
      location: { type: 'Point', coordinates: [fuzzedLng, fuzzedLat] },
      lat: fuzzedLat,
      lng: fuzzedLng,
      isObfuscated: true,
      uncertaintyMeters: ctx.maxRadiusM,
    };
  }

  return {
    location: { type: 'Point', coordinates: [lng, lat] },
    lat,
    lng,
    isObfuscated: false,
    uncertaintyMeters: null,
  };
}

/**
 * Redacts a camera station location whenever any sighting linked to that camera
 * involves a sensitive species and the caller lacks `view_precise_location`.
 */
export function redactCameraLocationForContext(
  rawLocation: unknown,
  cameraId: string,
  sensitiveCameraIds: Set<string>,
  ctx: ProjectPrivacyContext
): RedactedLocationResult {
  const parsed = parseLocationPoint(rawLocation);
  if (!parsed) {
    return {
      location: null,
      lat: null,
      lng: null,
      isObfuscated: false,
      uncertaintyMeters: null,
    };
  }

  const [lng, lat] = parsed.coordinates;
  if (!ctx.canViewPreciseLocation && sensitiveCameraIds.has(cameraId)) {
    const seed = getPlaceFuzzSeed(lat, lng, cameraId);
    const [fuzzedLat, fuzzedLng] = fuzzCoordinates(lat, lng, seed, {
      minRadiusM: ctx.minRadiusM,
      maxRadiusM: ctx.maxRadiusM,
    });
    return {
      location: { type: 'Point', coordinates: [fuzzedLng, fuzzedLat] },
      lat: fuzzedLat,
      lng: fuzzedLng,
      isObfuscated: true,
      uncertaintyMeters: ctx.maxRadiusM,
    };
  }

  return {
    location: { type: 'Point', coordinates: [lng, lat] },
    lat,
    lng,
    isObfuscated: false,
    uncertaintyMeters: null,
  };
}

/**
 * Fetches IDs of cameras in a project that have recorded at least one sensitive
 * species sighting using the trigger-maintained `cameras.has_sensitive_species`
 * column instead of scanning the entire sightings table.
 *
 * When per-project overrides are configured, performs targeted filtered queries
 * only for the overridden species IDs.
 */
export async function getSensitiveCameraIds(
  projectId: string,
  overrides: SensitiveSpeciesOverrides
): Promise<Set<string>> {
  const { data: flaggedCameras } = await supabase
    .from('cameras')
    .select('id')
    .eq('project_id', projectId)
    .eq('has_sensitive_species', true);

  const sensitiveCameras = new Set<string>(
    (flaggedCameras || []).map((c: { id: string }) => c.id).filter(Boolean)
  );

  // Per-project override inclusions (targeted query on overridden IDs only)
  if (overrides.include_species_ids.length > 0) {
    const { data: included } = await supabase
      .from('sightings')
      .select('camera_id')
      .eq('project_id', projectId)
      .not('camera_id', 'is', null)
      .in('species_id', overrides.include_species_ids);

    for (const row of included || []) {
      if (row.camera_id) sensitiveCameras.add(row.camera_id);
    }
  }

  // Per-project override exclusions: re-check only currently flagged cameras
  if (overrides.exclude_species_ids.length > 0 && sensitiveCameras.size > 0) {
    const flaggedIds = Array.from(sensitiveCameras);
    const { data: camSightings } = await supabase
      .from('sightings')
      .select('camera_id, species_id, species ( id, scientific_name, conservation_status, is_sensitive )')
      .eq('project_id', projectId)
      .in('camera_id', flaggedIds);

    sensitiveCameras.clear();
    for (const s of camSightings || []) {
      if (!s.camera_id) continue;
      const sp = s.species as SpeciesSensitivityInput | null;
      if (isSpeciesSensitive({ ...sp, id: sp?.id || s.species_id }, overrides)) {
        sensitiveCameras.add(s.camera_id);
      }
    }
  }

  return sensitiveCameras;
}

/**
 * Expands a query bounding box by the configured maximum obfuscation radius
 * so restricted callers cannot binary-search exact coordinates via shrinking bbox filters.
 */
export function expandBoundingBoxForRedaction(
  bbox: { lngMin: number; latMin: number; lngMax: number; latMax: number },
  maxRadiusM: number
): { lngMin: number; latMin: number; lngMax: number; latMax: number } {
  const latBufferDeg = (maxRadiusM / 111_000) * 1.15;
  const maxAbsLat = Math.max(Math.abs(bbox.latMin), Math.abs(bbox.latMax));
  const cosLat = Math.max(0.1, Math.cos((maxAbsLat * Math.PI) / 180));
  const lngBufferDeg = latBufferDeg / cosLat;

  return {
    latMin: Math.max(-90, bbox.latMin - latBufferDeg),
    latMax: Math.min(90, bbox.latMax + latBufferDeg),
    lngMin: Math.max(-180, bbox.lngMin - lngBufferDeg),
    lngMax: Math.min(180, bbox.lngMax + lngBufferDeg),
  };
}

/**
 * Coarsens a geographic bounding box to a grid step (default 0.05 deg ≈ 5.5 km)
 * with outward rounding so exact extreme camera coordinates cannot be derived
 * from provenance certificates or aggregate metadata.
 */
export function coarsenBoundingBox(bbox: GeoBoundingBox, stepDeg: number = 0.05): GeoBoundingBox {
  const roundDown = (val: number) => Math.floor(val / stepDeg) * stepDeg;
  const roundUp = (val: number) => Math.ceil(val / stepDeg) * stepDeg;

  const minLat = Math.max(-90, Number((roundDown(bbox.min_lat) - stepDeg).toFixed(4)));
  const maxLat = Math.min(90, Number((roundUp(bbox.max_lat) + stepDeg).toFixed(4)));
  const minLng = Math.max(-180, Number((roundDown(bbox.min_lng) - stepDeg).toFixed(4)));
  const maxLng = Math.min(180, Number((roundUp(bbox.max_lng) + stepDeg).toFixed(4)));

  return {
    min_lat: minLat,
    max_lat: maxLat,
    min_lng: minLng,
    max_lng: maxLng,
  };
}
