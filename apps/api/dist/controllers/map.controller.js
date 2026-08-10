"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportMapGeoJSON = exports.getMapSightingDetail = exports.getMapSightings = void 0;
const supabase_1 = require("../db/supabase");
const storage_service_1 = require("../services/storage.service");
// --- Helpers ---
/**
 * Parse bbox query param: "lng_min,lat_min,lng_max,lat_max"
 * Returns a PostGIS ST_MakeEnvelope(..., 4326) string for use in RPC calls.
 */
function parseBbox(bbox) {
    const parts = bbox.split(',').map(Number);
    if (parts.length !== 4 || parts.some(isNaN))
        return null;
    const [lngMin, latMin, lngMax, latMax] = parts;
    return { lngMin, latMin, lngMax, latMax };
}
// --- GET /projects/:projectId/map/sightings ---
// Viewport-scoped query — only points within the current bbox, never the whole project.
// Returns lightweight fields only (id, lat, lng, species, status, thumbnail key).
const getMapSightings = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { bbox, folder, tag, species, status, dateFrom, dateTo } = req.query;
        if (!bbox) {
            return res.status(400).json({ error: { code: 'BBOX_REQUIRED', message: 'bbox query param is required (lng_min,lat_min,lng_max,lat_max)' } });
        }
        const bboxParsed = parseBbox(bbox);
        if (!bboxParsed) {
            return res.status(400).json({ error: { code: 'BBOX_INVALID', message: 'bbox must be 4 comma-separated numbers: lng_min,lat_min,lng_max,lat_max' } });
        }
        const { lngMin, latMin, lngMax, latMax } = bboxParsed;
        // Use PostGIS && operator with ST_MakeEnvelope for GIST-index-backed bbox query.
        // We use Supabase's rpc or raw filter via .filter() with PostGIS expression.
        // Since Supabase JS client doesn't expose ST_MakeEnvelope directly, we use
        // the PostGIS WKT envelope approach via .filter with the && operator.
        const envelopeWkt = `POLYGON((${lngMin} ${latMin},${lngMax} ${latMin},${lngMax} ${latMax},${lngMin} ${latMax},${lngMin} ${latMin}))`;
        let query = supabase_1.supabase
            .from('sightings')
            .select(`
        id,
        status,
        s3_object_key,
        timestamp,
        location_source,
        species ( common_name ),
        metadata
      `)
            .eq('project_id', projectId)
            .not('location', 'is', null)
            .filter('location', 'ov', `SRID=4326;${envelopeWkt}`);
        if (folder && folder !== 'null') {
            query = query.eq('folder_id', folder);
        }
        if (status && status !== 'all') {
            query = query.eq('status', status);
        }
        if (species) {
            // Species filter: join on species table
            const { data: speciesData } = await supabase_1.supabase
                .from('species')
                .select('id')
                .ilike('common_name', `%${species}%`);
            const speciesIds = speciesData?.map(s => s.id) || [];
            if (speciesIds.length > 0) {
                query = query.in('species_id', speciesIds);
            }
            else {
                // No matching species — return empty
                return res.json({ data: [], noLocationCount: 0 });
            }
        }
        if (tag) {
            const tagIds = tag.split(',');
            const { data: sightingTagsData } = await supabase_1.supabase
                .from('sighting_tags')
                .select('sighting_id')
                .in('tag_id', tagIds);
            const sightingIds = sightingTagsData?.map(st => st.sighting_id) || [];
            if (sightingIds.length > 0) {
                query = query.in('id', sightingIds);
            }
            else {
                return res.json({ data: [], noLocationCount: 0 });
            }
        }
        if (dateFrom) {
            query = query.gte('timestamp', dateFrom);
        }
        if (dateTo) {
            query = query.lte('timestamp', dateTo);
        }
        const { data: sightings, error } = await query;
        if (error)
            throw error;
        // Also fetch no-location count for the same project+filters (excluding bbox)
        let noLocQuery = supabase_1.supabase
            .from('sightings')
            .select('id', { count: 'exact', head: true })
            .eq('project_id', projectId)
            .is('location', null);
        if (status && status !== 'all')
            noLocQuery = noLocQuery.eq('status', status);
        const { count: noLocationCount } = await noLocQuery;
        // Shape: extract lat/lng from PostGIS location (returned as GeoJSON by Supabase)
        const points = (sightings || []).map((s) => {
            const loc = s.location;
            const coords = loc?.coordinates;
            const meta = s.metadata;
            const speciesInfo = s.species;
            return {
                id: s.id,
                lng: coords?.[0] ?? null,
                lat: coords?.[1] ?? null,
                status: s.status,
                species: speciesInfo?.common_name ?? null,
                confidence: meta?.confidence ?? null,
                thumbnail_key: s.s3_object_key,
                timestamp: s.timestamp,
                location_source: s.location_source,
            };
        }).filter(p => p.lat !== null && p.lng !== null);
        res.json({ data: points, noLocationCount: noLocationCount ?? 0 });
    }
    catch (error) {
        next(error);
    }
};
exports.getMapSightings = getMapSightings;
// --- GET /projects/:projectId/map/sightings/:sightingId ---
// Full detail for a single sighting — fetched only when a popup opens.
const getMapSightingDetail = async (req, res, next) => {
    try {
        const { projectId, sightingId } = req.params;
        const { data: sighting, error } = await supabase_1.supabase
            .from('sightings')
            .select(`
        *,
        species ( common_name, scientific_name ),
        cameras ( name, location, is_demo ),
        sighting_tags ( tag_id )
      `)
            .eq('id', sightingId)
            .eq('project_id', projectId)
            .single();
        if (error || !sighting) {
            return res.status(404).json({ error: { code: 'SIGHTING_NOT_FOUND', message: 'Sighting not found' } });
        }
        // Generate presigned URL only if there's media
        let mediaUrl = null;
        if (sighting.s3_object_key) {
            mediaUrl = await (0, storage_service_1.getPresignedDownloadUrl)(sighting.s3_object_key);
        }
        res.json({ data: { ...sighting, mediaUrl } });
    }
    catch (error) {
        next(error);
    }
};
exports.getMapSightingDetail = getMapSightingDetail;
// --- GET /projects/:projectId/map/sightings/geojson-export ---
// GeoJSON export — reuses the same bbox/filter pattern as the Excel export (§3.5).
// Outputs a GeoJSON FeatureCollection of the filtered, located sightings.
const exportMapGeoJSON = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { bbox, folder, tag, species, status, dateFrom, dateTo } = req.query;
        let query = supabase_1.supabase
            .from('sightings')
            .select(`
        id,
        status,
        s3_object_key,
        timestamp,
        location,
        location_source,
        metadata,
        notes,
        species ( common_name, scientific_name ),
        sighting_tags ( tag_id ),
        cameras ( name )
      `)
            .eq('project_id', projectId)
            .not('location', 'is', null)
            .order('timestamp', { ascending: false });
        // Apply bbox filter if provided
        if (bbox) {
            const bboxParsed = parseBbox(bbox);
            if (bboxParsed) {
                const { lngMin, latMin, lngMax, latMax } = bboxParsed;
                const envelopeWkt = `POLYGON((${lngMin} ${latMin},${lngMax} ${latMin},${lngMax} ${latMax},${lngMin} ${latMax},${lngMin} ${latMin}))`;
                query = query.filter('location', 'ov', `SRID=4326;${envelopeWkt}`);
            }
        }
        if (folder && folder !== 'null')
            query = query.eq('folder_id', folder);
        if (status && status !== 'all')
            query = query.eq('status', status);
        if (dateFrom)
            query = query.gte('timestamp', dateFrom);
        if (dateTo)
            query = query.lte('timestamp', dateTo);
        if (species) {
            const { data: speciesData } = await supabase_1.supabase
                .from('species')
                .select('id')
                .ilike('common_name', `%${species}%`);
            const speciesIds = speciesData?.map(s => s.id) || [];
            if (speciesIds.length > 0) {
                query = query.in('species_id', speciesIds);
            }
            else {
                // No matches — return empty FeatureCollection
                res.setHeader('Content-Type', 'application/geo+json');
                res.setHeader('Content-Disposition', 'attachment; filename=sightings_export.geojson');
                return res.json({ type: 'FeatureCollection', features: [] });
            }
        }
        if (tag) {
            const tagIds = tag.split(',');
            const { data: sightingTagsData } = await supabase_1.supabase
                .from('sighting_tags')
                .select('sighting_id')
                .in('tag_id', tagIds);
            const sightingIds = sightingTagsData?.map(st => st.sighting_id) || [];
            if (sightingIds.length > 0) {
                query = query.in('id', sightingIds);
            }
            else {
                res.setHeader('Content-Type', 'application/geo+json');
                res.setHeader('Content-Disposition', 'attachment; filename=sightings_export.geojson');
                return res.json({ type: 'FeatureCollection', features: [] });
            }
        }
        const { data: sightings, error } = await query;
        if (error)
            throw error;
        const features = (sightings || []).map((s) => {
            const loc = s.location;
            const coords = loc?.coordinates;
            const meta = s.metadata;
            const speciesInfo = s.species;
            const cameraInfo = s.cameras;
            return {
                type: 'Feature',
                geometry: coords ? {
                    type: 'Point',
                    coordinates: [coords[0], coords[1]],
                } : null,
                properties: {
                    id: s.id,
                    status: s.status,
                    species: speciesInfo?.common_name ?? null,
                    scientific_name: speciesInfo?.scientific_name ?? null,
                    confidence: meta?.confidence ?? null,
                    timestamp: s.timestamp,
                    location_source: s.location_source,
                    camera: cameraInfo?.name ?? null,
                    camera_is_demo: cameraInfo?.is_demo ?? false,
                    latitude: coords ? coords[1] : null,
                    longitude: coords ? coords[0] : null,
                    notes: s.notes,
                    app_link: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/explorer?sightingId=${s.id}`,
                },
            };
        });
        res.setHeader('Content-Type', 'application/geo+json');
        res.setHeader('Content-Disposition', 'attachment; filename=sightings_export.geojson');
        res.json({ type: 'FeatureCollection', features });
    }
    catch (error) {
        next(error);
    }
};
exports.exportMapGeoJSON = exportMapGeoJSON;
