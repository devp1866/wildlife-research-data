import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { getPresignedDownloadUrl } from '../services/storage.service';
import { parseWkbPoint } from '../utils/geo';
import {
  expandBoundingBoxForRedaction,
  getSensitiveCameraIds,
  loadProjectPrivacyContext,
  redactCameraLocationForContext,
  redactPointForContext,
} from '../services/location-privacy.service';
import { assertValidUuid } from '../utils/security';

// --- Helpers ---

function parseBbox(bbox: string): { lngMin: number; latMin: number; lngMax: number; latMax: number } | null {
  const parts = bbox.split(',').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isFinite(n))) return null;
  const [lngMin, latMin, lngMax, latMax] = parts;
  if (latMin < -90 || latMax > 90 || lngMin < -180 || lngMax > 180) return null;
  return { lngMin, latMin, lngMax, latMax };
}

// --- GET /projects/:projectId/map/sightings ---
// Viewport-scoped query — only points within the current bbox, never the whole project.
// Returns lightweight fields only (id, lat, lng, species, status, thumbnail key).
export const getMapSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { bbox, folder, tag, species, status, dateFrom, dateTo } = req.query;

    if (!bbox) {
      return res.status(400).json({ error: { code: 'BBOX_REQUIRED', message: 'bbox query param is required (lng_min,lat_min,lng_max,lat_max)' } });
    }

    const bboxParsed = parseBbox(bbox as string);
    if (!bboxParsed) {
      return res.status(400).json({ error: { code: 'BBOX_INVALID', message: 'bbox must be 4 comma-separated numbers: lng_min,lat_min,lng_max,lat_max' } });
    }

    const { lngMin, latMin, lngMax, latMax } = bboxParsed;
    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);

    // Widen DB envelope for restricted callers so shrinking bbox filters cannot binary-search true coords
    const queryBbox = privacyCtx.canViewPreciseLocation
      ? bboxParsed
      : expandBoundingBoxForRedaction(bboxParsed, privacyCtx.maxRadiusM);

    const envelopeWkt = `POLYGON((${queryBbox.lngMin} ${queryBbox.latMin},${queryBbox.lngMax} ${queryBbox.latMin},${queryBbox.lngMax} ${queryBbox.latMax},${queryBbox.lngMin} ${queryBbox.latMax},${queryBbox.lngMin} ${queryBbox.latMin}))`;

    let query = supabase
      .from('sightings')
      .select(`
        id,
        camera_id,
        status,
        s3_object_key,
        timestamp,
        location,
        location_source,
        species ( id, common_name, scientific_name, conservation_status, is_sensitive ),
        metadata
      `)
      .eq('project_id', projectId)
      .not('location', 'is', null)
      .filter('location', 'ov', `SRID=4326;${envelopeWkt}`);

    if (folder && folder !== 'null') {
      query = query.eq('folder_id', folder as string);
    }
    if (status && status !== 'all') {
      if (status === 'human_activity') {
        query = (query as any).not('metadata->human_activity', 'is', null);
      } else {
        query = query.eq('status', status as string);
      }
    }
    if (species) {
      // Species filter: join on species table
      const { data: speciesData } = await supabase
        .from('species')
        .select('id')
        .ilike('common_name', `%${species}%`);
      const speciesIds = speciesData?.map(s => s.id) || [];
      if (speciesIds.length > 0) {
        query = query.in('species_id', speciesIds);
      } else {
        // No matching species — return empty
        return res.json({ data: [], noLocationCount: 0 });
      }
    }
    if (tag) {
      const tagIds = (tag as string).split(',');
      const { data: sightingTagsData } = await supabase
        .from('sighting_tags')
        .select('sighting_id')
        .in('tag_id', tagIds);
      const sightingIds = sightingTagsData?.map(st => st.sighting_id) || [];
      if (sightingIds.length > 0) {
        query = query.in('id', sightingIds);
      } else {
        return res.json({ data: [], noLocationCount: 0 });
      }
    }
    if (dateFrom) {
      query = query.gte('timestamp', dateFrom as string);
    }
    if (dateTo) {
      query = query.lte('timestamp', dateTo as string);
    }

    const { data: sightings, error } = await query;
    if (error) throw error;

    // Also fetch no-location count for the same project+filters (excluding bbox)
    let noLocQuery = supabase
      .from('sightings')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', projectId)
      .is('location', null);
    if (status && status !== 'all') {
      if (status === 'human_activity') {
        noLocQuery = noLocQuery.not('metadata->human_activity', 'is', null);
      } else {
        noLocQuery = noLocQuery.eq('status', status as string);
      }
    }

    const { count: noLocationCount } = await noLocQuery;

    // Shape: extract lat/lng from PostGIS location and apply centralized HMAC privacy redaction
    const points = (sightings || []).map((s: Record<string, unknown>) => {
      const meta = s.metadata as Record<string, unknown> | null;
      const speciesInfo = s.species as { id?: string; common_name?: string; conservation_status?: string; is_sensitive?: boolean | null } | null;
      const redacted = redactPointForContext(s.location, s.camera_id as string | null, speciesInfo, privacyCtx);

      return {
        id: s.id,
        lng: redacted.lng,
        lat: redacted.lat,
        status: s.status,
        species: speciesInfo?.common_name ?? null,
        conservation_status: speciesInfo?.conservation_status ?? null,
        is_obfuscated: redacted.isObfuscated,
        confidence: (meta?.confidence as number) ?? null,
        human_activity: meta?.human_activity ?? null,
        thumbnail_key: s.s3_object_key,
        timestamp: s.timestamp,
        location_source: s.location_source,
      };
    }).filter((p) => {
      if (p.lat === null || p.lng === null) return false;
      // Enforce requested bbox on POST-redaction coordinates to defeat bbox oracle probing
      return p.lat >= latMin && p.lat <= latMax && p.lng >= lngMin && p.lng <= lngMax;
    });

    res.json({ data: points, noLocationCount: noLocationCount ?? 0 });
  } catch (error) {
    next(error);
  }
};

// --- GET /projects/:projectId/map/sightings/:sightingId ---
// Full detail for a single sighting — fetched only when a popup opens.
export const getMapSightingDetail = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    assertValidUuid(sightingId, 'sightingId');

    const { data: sighting, error } = await supabase
      .from('sightings')
      .select(`
        *,
        species ( id, common_name, scientific_name, conservation_status, is_sensitive ),
        cameras ( id, name, location, is_demo ),
        sighting_tags ( tag_id )
      `)
      .eq('id', sightingId)
      .eq('project_id', projectId)
      .single();

    if (error || !sighting) {
      return res.status(404).json({ error: { code: 'SIGHTING_NOT_FOUND', message: 'Sighting not found' } });
    }

    // Generate presigned URL only if there's media
    let mediaUrl: string | null = null;
    if (sighting.s3_object_key) {
      mediaUrl = await getPresignedDownloadUrl(sighting.s3_object_key);
    }

    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);
    const speciesInfo = sighting.species as { id?: string; conservation_status?: string | null; is_sensitive?: boolean | null } | null;
    const redactedSighting = redactPointForContext(sighting.location, sighting.camera_id, speciesInfo, privacyCtx);

    let camLoc = sighting.cameras?.location ? parseWkbPoint(sighting.cameras.location) || sighting.cameras.location : null;
    let isObfuscated = redactedSighting.isObfuscated;

    if (!privacyCtx.canViewPreciseLocation && sighting.cameras?.id && sighting.cameras?.location) {
      const sensitiveCameraIds = await getSensitiveCameraIds(projectId, privacyCtx.overrides);
      if (redactedSighting.isObfuscated) {
        sensitiveCameraIds.add(sighting.cameras.id);
      }
      const redactedCam = redactCameraLocationForContext(
        sighting.cameras.location,
        sighting.cameras.id,
        sensitiveCameraIds,
        privacyCtx
      );
      camLoc = redactedCam.location;
      if (redactedCam.isObfuscated) isObfuscated = true;
    }

    const parsedSighting = {
      ...sighting,
      location: redactedSighting.location,
      is_obfuscated: isObfuscated,
      cameras: sighting.cameras ? { ...sighting.cameras, location: camLoc } : sighting.cameras,
      mediaUrl
    };

    res.json({ data: parsedSighting });
  } catch (error) {
    next(error);
  }
};

// --- GET /projects/:projectId/map/sightings/geojson-export ---
// GeoJSON export — reuses the same bbox/filter pattern as the Excel export (§3.5).
// Outputs a GeoJSON FeatureCollection of the filtered, located sightings.
export const exportMapGeoJSON = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { bbox, folder, tag, species, status, dateFrom, dateTo } = req.query;

    const privacyCtx = await loadProjectPrivacyContext(req.user?.id, projectId, req.userRole);
    const parsedRequestedBbox = bbox ? parseBbox(bbox as string) : null;

    let query = supabase
      .from('sightings')
      .select(`
        id,
        camera_id,
        status,
        s3_object_key,
        timestamp,
        location,
        location_source,
        metadata,
        notes,
        species ( id, common_name, scientific_name, conservation_status, is_sensitive ),
        sighting_tags ( tag_id ),
        cameras ( name, is_demo )
      `)
      .eq('project_id', projectId)
      .not('location', 'is', null)
      .order('timestamp', { ascending: false });

    // Apply bbox filter if provided (widened when caller lacks view_precise_location)
    if (parsedRequestedBbox) {
      const queryBbox = privacyCtx.canViewPreciseLocation
        ? parsedRequestedBbox
        : expandBoundingBoxForRedaction(parsedRequestedBbox, privacyCtx.maxRadiusM);
      const { lngMin, latMin, lngMax, latMax } = queryBbox;
      const envelopeWkt = `POLYGON((${lngMin} ${latMin},${lngMax} ${latMin},${lngMax} ${latMax},${lngMin} ${latMax},${lngMin} ${latMin}))`;
      query = query.filter('location', 'ov', `SRID=4326;${envelopeWkt}`);
    }

    if (folder && folder !== 'null') query = query.eq('folder_id', folder as string);
    if (status && status !== 'all') query = query.eq('status', status as string);
    if (dateFrom) query = query.gte('timestamp', dateFrom as string);
    if (dateTo) query = query.lte('timestamp', dateTo as string);
    if (species) {
      const { data: speciesData } = await supabase
        .from('species')
        .select('id')
        .ilike('common_name', `%${species}%`);
      const speciesIds = speciesData?.map(s => s.id) || [];
      if (speciesIds.length > 0) {
        query = query.in('species_id', speciesIds);
      } else {
        // No matches — return empty FeatureCollection
        res.setHeader('Content-Type', 'application/geo+json');
        res.setHeader('Content-Disposition', 'attachment; filename=sightings_export.geojson');
        return res.json({ type: 'FeatureCollection', features: [] });
      }
    }
    if (tag) {
      const tagIds = (tag as string).split(',');
      const { data: sightingTagsData } = await supabase
        .from('sighting_tags')
        .select('sighting_id')
        .in('tag_id', tagIds);
      const sightingIds = sightingTagsData?.map(st => st.sighting_id) || [];
      if (sightingIds.length > 0) {
        query = query.in('id', sightingIds);
      } else {
        res.setHeader('Content-Type', 'application/geo+json');
        res.setHeader('Content-Disposition', 'attachment; filename=sightings_export.geojson');
        return res.json({ type: 'FeatureCollection', features: [] });
      }
    }

    const { data: sightings, error } = await query;
    if (error) throw error;

    const features = (sightings || []).map((s: Record<string, unknown>) => {
      const meta = s.metadata as Record<string, unknown> | null;
      const speciesInfo = s.species as { id?: string; common_name?: string; scientific_name?: string; conservation_status?: string | null; is_sensitive?: boolean | null } | null;
      const cameraInfo = s.cameras as { name?: string; is_demo?: boolean } | null;
      const redacted = redactPointForContext(s.location, s.camera_id as string | null, speciesInfo, privacyCtx);

      return {
        type: 'Feature',
        geometry: redacted.location,
        properties: {
          id: s.id,
          status: s.status,
          species: speciesInfo?.common_name ?? null,
          scientific_name: speciesInfo?.scientific_name ?? null,
          is_obfuscated: redacted.isObfuscated,
          confidence: (meta?.confidence as number) ?? null,
          timestamp: s.timestamp,
          location_source: s.location_source,
          camera: cameraInfo?.name ?? null,
          camera_is_demo: cameraInfo?.is_demo ?? false,
          latitude: redacted.lat,
          longitude: redacted.lng,
          notes: s.notes,
          app_link: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/explorer?sightingId=${s.id}`,
        },
      };
    }).filter((feature) => {
      if (!parsedRequestedBbox || !feature.geometry) return true;
      const [lng, lat] = feature.geometry.coordinates;
      return (
        lat >= parsedRequestedBbox.latMin &&
        lat <= parsedRequestedBbox.latMax &&
        lng >= parsedRequestedBbox.lngMin &&
        lng <= parsedRequestedBbox.lngMax
      );
    });

    res.setHeader('Content-Type', 'application/geo+json');
    res.setHeader('Content-Disposition', 'attachment; filename=sightings_export.geojson');
    res.json({ type: 'FeatureCollection', features });
  } catch (error) {
    next(error);
  }
};
