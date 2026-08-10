"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteCamera = exports.updateCamera = exports.createCamera = exports.getCameras = void 0;
const supabase_1 = require("../db/supabase");
// ---------------------------------------------------------------------------
// Coordinate validation — server-side, not just client-side
// ---------------------------------------------------------------------------
function validateCoordinates(lat, lng) {
    const latNum = Number(lat);
    const lngNum = Number(lng);
    if (isNaN(latNum) || isNaN(lngNum))
        return 'lat and lng must be numbers';
    if (latNum < -90 || latNum > 90)
        return 'lat must be between -90 and 90';
    if (lngNum < -180 || lngNum > 180)
        return 'lng must be between -180 and 180';
    return null;
}
// ---------------------------------------------------------------------------
// GET /projects/:projectId/cameras
// ---------------------------------------------------------------------------
const getCameras = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { data, error } = await supabase_1.supabase
            .from('cameras')
            .select('*')
            .eq('project_id', projectId)
            .order('name');
        if (error)
            throw error;
        res.json({ data });
    }
    catch (error) {
        next(error);
    }
};
exports.getCameras = getCameras;
// ---------------------------------------------------------------------------
// POST /projects/:projectId/cameras
// ---------------------------------------------------------------------------
const createCamera = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { name, location, install_date, is_demo } = req.body;
        if (!name || typeof name !== 'string' || name.trim().length === 0) {
            return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Camera name is required' } });
        }
        let locationPoint = null;
        if (location && location.lat !== undefined && location.lng !== undefined) {
            const validationError = validateCoordinates(location.lat, location.lng);
            if (validationError) {
                return res.status(400).json({ error: { code: 'INVALID_COORDINATES', message: validationError } });
            }
            locationPoint = `POINT(${location.lng} ${location.lat})`;
        }
        const { data, error } = await supabase_1.supabase
            .from('cameras')
            .insert({
            project_id: projectId,
            name: name.trim(),
            location: locationPoint,
            install_date: install_date || null,
            is_demo: is_demo === true || is_demo === 'true' ? true : false,
        })
            .select()
            .single();
        if (error)
            throw error;
        res.status(201).json({ data });
    }
    catch (error) {
        next(error);
    }
};
exports.createCamera = createCamera;
// ---------------------------------------------------------------------------
// PATCH /projects/:projectId/cameras/:cameraId
// ---------------------------------------------------------------------------
const updateCamera = async (req, res, next) => {
    try {
        const { projectId, cameraId } = req.params;
        const { name, location, install_date, is_demo } = req.body;
        // Verify the camera belongs to this project (prevents cross-project tampering)
        const { data: existing, error: fetchError } = await supabase_1.supabase
            .from('cameras')
            .select('id')
            .eq('id', cameraId)
            .eq('project_id', projectId)
            .single();
        if (fetchError || !existing) {
            return res.status(404).json({ error: { code: 'CAMERA_NOT_FOUND', message: 'Camera not found in this project' } });
        }
        const updatePayload = {};
        if (name !== undefined) {
            if (typeof name !== 'string' || name.trim().length === 0) {
                return res.status(400).json({ error: { code: 'INVALID_INPUT', message: 'Camera name cannot be empty' } });
            }
            updatePayload.name = name.trim();
        }
        if (location !== undefined) {
            if (location === null) {
                updatePayload.location = null;
            }
            else if (location.lat !== undefined && location.lng !== undefined) {
                const validationError = validateCoordinates(location.lat, location.lng);
                if (validationError) {
                    return res.status(400).json({ error: { code: 'INVALID_COORDINATES', message: validationError } });
                }
                updatePayload.location = `POINT(${location.lng} ${location.lat})`;
            }
        }
        if (install_date !== undefined)
            updatePayload.install_date = install_date || null;
        if (is_demo !== undefined)
            updatePayload.is_demo = is_demo === true || is_demo === 'true';
        const { data, error } = await supabase_1.supabase
            .from('cameras')
            .update(updatePayload)
            .eq('id', cameraId)
            .eq('project_id', projectId)
            .select()
            .single();
        if (error)
            throw error;
        res.json({ data });
    }
    catch (error) {
        next(error);
    }
};
exports.updateCamera = updateCamera;
// ---------------------------------------------------------------------------
// DELETE /projects/:projectId/cameras/:cameraId
// ---------------------------------------------------------------------------
const deleteCamera = async (req, res, next) => {
    try {
        const { projectId, cameraId } = req.params;
        // Verify ownership before deleting
        const { data: existing, error: fetchError } = await supabase_1.supabase
            .from('cameras')
            .select('id')
            .eq('id', cameraId)
            .eq('project_id', projectId)
            .single();
        if (fetchError || !existing) {
            return res.status(404).json({ error: { code: 'CAMERA_NOT_FOUND', message: 'Camera not found in this project' } });
        }
        // ON DELETE SET NULL is already defined on sightings.camera_id FK —
        // deleting a camera sets sightings.camera_id = NULL automatically.
        // location_source on those sightings is NOT changed (it records history of how
        // the location was resolved at write-time per Architecture.md §3.6).
        const { error } = await supabase_1.supabase
            .from('cameras')
            .delete()
            .eq('id', cameraId)
            .eq('project_id', projectId);
        if (error)
            throw error;
        res.json({ success: true });
    }
    catch (error) {
        next(error);
    }
};
exports.deleteCamera = deleteCamera;
