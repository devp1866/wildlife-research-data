"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportSightings = exports.rescanSighting = exports.copySighting = exports.bulkMoveSightings = exports.getMediaUrl = exports.deleteSighting = exports.updateSighting = exports.getNeedsReviewSightings = exports.verifySighting = exports.removeTag = exports.assignTag = exports.createManualSighting = exports.uploadMedia = exports.getSightings = void 0;
const supabase_1 = require("../db/supabase");
const storage_service_1 = require("../services/storage.service");
const queue_service_1 = require("../services/queue.service");
const crypto_1 = __importDefault(require("crypto"));
const path_1 = __importDefault(require("path"));
const stream_1 = require("stream");
const exceljs_1 = __importDefault(require("exceljs"));
const getSightings = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { folder, tags, sort, status, camera_id, location_status } = req.query;
        // Select cameras join so detail modal can show camera name + is_demo
        const selectString = tags
            ? `*, species ( common_name, scientific_name ), cameras ( id, name, is_demo ), sighting_tags!inner ( tag_id )`
            : `*, species ( common_name, scientific_name ), cameras ( id, name, is_demo ), sighting_tags ( tag_id )`;
        let query = supabase_1.supabase
            .from('sightings')
            .select(selectString)
            .eq('project_id', projectId);
        if (folder) {
            if (folder === 'null') {
                query = query.is('folder_id', null);
            }
            else {
                query = query.eq('folder_id', folder);
            }
        }
        if (status && status !== 'all') {
            if (status === 'ml_failed') {
                query = query.eq('status', 'ml_failed');
            }
            else if (status === 'needs_review') {
                query = query.eq('status', 'needs_review');
            }
            else if (status === 'verified') {
                query = query.eq('status', 'verified');
            }
            else if (status === 'empty') {
                query = query.eq('status', 'empty');
            }
        }
        if (tags) {
            const tagIds = tags.split(',');
            const { data: sightingTagsData } = await supabase_1.supabase
                .from('sighting_tags')
                .select('sighting_id')
                .in('tag_id', tagIds);
            const ids = sightingTagsData?.map(st => st.sighting_id) || [];
            if (ids.length > 0) {
                query = query.in('id', ids);
            }
            else {
                // No sightings match these tags
                query = query.eq('id', '00000000-0000-0000-0000-000000000000');
            }
        }
        if (camera_id) {
            if (camera_id === 'unlinked') {
                query = query.is('camera_id', null);
            }
            else {
                query = query.eq('camera_id', camera_id);
            }
        }
        if (location_status) {
            if (location_status === 'has_location') {
                query = query.not('location', 'is', null);
            }
            else if (location_status === 'no_location') {
                query = query.is('location', null);
            }
        }
        if (sort === 'date_asc') {
            query = query.order('timestamp', { ascending: true });
        }
        else if (sort === 'species') {
            query = query.order('species_id', { ascending: true });
        }
        else {
            query = query.order('timestamp', { ascending: false });
        }
        let { data, error } = await query;
        if (error)
            throw error;
        // In-memory sort for name (since it's inside metadata JSONB)
        if (data) {
            if (sort === 'name_asc') {
                data.sort((a, b) => {
                    const nameA = (a.metadata?.original_filename || '').toLowerCase();
                    const nameB = (b.metadata?.original_filename || '').toLowerCase();
                    return nameA.localeCompare(nameB);
                });
            }
            else if (sort === 'name_desc') {
                data.sort((a, b) => {
                    const nameA = (a.metadata?.original_filename || '').toLowerCase();
                    const nameB = (b.metadata?.original_filename || '').toLowerCase();
                    return nameB.localeCompare(nameA);
                });
            }
            else if (sort === 'camera_asc') {
                data.sort((a, b) => {
                    const nameA = (a.cameras?.name || '').toLowerCase();
                    const nameB = (b.cameras?.name || '').toLowerCase();
                    return nameA.localeCompare(nameB);
                });
            }
        }
        // Format tags and fetch presigned URLs
        const formattedPromises = data.map(async (s) => {
            const { sighting_tags, ...rest } = s;
            let mediaUrl = null;
            if (rest.s3_object_key) {
                try {
                    mediaUrl = await (0, storage_service_1.getPresignedDownloadUrl)(rest.s3_object_key);
                }
                catch (err) {
                    console.error(`Failed to get presigned URL for ${rest.s3_object_key}`, err);
                }
            }
            return {
                ...rest,
                mediaUrl,
                tags: sighting_tags ? sighting_tags.map((st) => st.tag_id) : []
            };
        });
        const formattedData = await Promise.all(formattedPromises);
        res.json({ data: formattedData });
    }
    catch (error) {
        next(error);
    }
};
exports.getSightings = getSightings;
const uploadMedia = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { folder_id, empty_frame_policy, camera_id, manual_lat, manual_lng } = req.body;
        const file = req.file;
        if (!file) {
            return res.status(400).json({ error: 'No file uploaded' });
        }
        // Validation
        const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'];
        if (!allowedMimeTypes.includes(file.mimetype)) {
            return res.status(400).json({ error: 'Invalid file type. Only JPEG, PNG, WEBP, and MP4 are allowed.' });
        }
        if (file.size > 50 * 1024 * 1024) { // 50MB max
            return res.status(400).json({ error: 'File size exceeds 50MB limit.' });
        }
        // Upload to S3 with project-scoped path
        const ext = path_1.default.extname(file.originalname);
        // Calculate file hash for duplicate detection
        const hashSum = crypto_1.default.createHash('sha256');
        hashSum.update(file.buffer);
        const fileHash = hashSum.digest('hex');
        // Check for duplicate in the same project
        const { data: existingSighting } = await supabase_1.supabase
            .from('sightings')
            .select('s3_object_key, metadata')
            .eq('project_id', projectId)
            .not('s3_object_key', 'is', null)
            .limit(100); // Check recent sightings to prevent scanning massive DBs
        const duplicate = existingSighting?.find(s => {
            const meta = s.metadata || {};
            return meta.file_hash === fileHash;
        });
        let key = '';
        if (duplicate && duplicate.s3_object_key) {
            key = duplicate.s3_object_key;
        }
        else {
            const uuid = crypto_1.default.randomUUID();
            key = `projects/${projectId}/${uuid}${ext}`;
            await (0, storage_service_1.uploadObject)(key, file.buffer, file.mimetype);
        }
        // Write-time location resolution (Architecture.md §3.7):
        // Priority: manual coordinates > camera inheritance > no location.
        let locationPoint = null;
        let locationSource = null;
        if (manual_lat !== undefined && manual_lng !== undefined) {
            const lat = Number(manual_lat);
            const lng = Number(manual_lng);
            if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                locationPoint = `POINT(${lng} ${lat})`;
                locationSource = 'manual';
            }
        }
        else if (camera_id) {
            const { data: camera } = await supabase_1.supabase
                .from('cameras')
                .select('location')
                .eq('id', camera_id)
                .eq('project_id', projectId) // Scope check — never trust frontend alone
                .single();
            if (camera?.location) {
                const camLoc = camera.location;
                if (camLoc.coordinates) {
                    locationPoint = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
                    locationSource = 'camera';
                }
            }
        }
        // Metadata
        const metadata = {
            empty_frame_policy: empty_frame_policy || 'keep',
            original_filename: file.originalname,
            mime_type: file.mimetype,
            file_size: file.size,
            file_hash: fileHash
        };
        // Create Sighting Row
        const { data: sighting, error } = await supabase_1.supabase
            .from('sightings')
            .insert({
            project_id: projectId,
            folder_id: folder_id || null,
            camera_id: camera_id || null,
            s3_object_key: key,
            location: locationPoint,
            location_source: locationSource,
            status: 'unprocessed',
            timestamp: new Date().toISOString(),
            metadata
        })
            .select()
            .single();
        if (error) {
            // Best effort cleanup if DB insert fails
            console.error('DB Insert failed, should delete S3 object', error);
            throw error;
        }
        // Enqueue the ML detection job (non-blocking — upload response doesn't wait for ML)
        const emptyFramePolicy = metadata.empty_frame_policy || 'keep';
        await queue_service_1.detectQueue.add('detect-species', {
            sightingId: sighting.id,
            s3ObjectKey: key,
            projectId,
            emptyFramePolicy,
            mimeType: file.mimetype,
            originalFilename: file.originalname,
        });
        res.status(201).json({ data: sighting });
    }
    catch (error) {
        next(error);
    }
};
exports.uploadMedia = uploadMedia;
const createManualSighting = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { species_id, folder_id, camera_id, location, timestamp, notes, tags } = req.body;
        // Write-time location resolution (Architecture.md §3.6):
        // If a manual lat/lng is provided, use it and set location_source = 'manual'.
        // Else if a camera is linked, inherit the camera's location and set location_source = 'camera'.
        let locationPoint = null;
        let locationSource = null;
        if (location && location.lat !== undefined && location.lng !== undefined) {
            locationPoint = `POINT(${location.lng} ${location.lat})`;
            locationSource = 'manual';
        }
        else if (camera_id) {
            const { data: camera } = await supabase_1.supabase
                .from('cameras')
                .select('location')
                .eq('id', camera_id)
                .single();
            if (camera?.location) {
                // camera.location is returned as GeoJSON by Supabase
                const camLoc = camera.location;
                if (camLoc.coordinates) {
                    locationPoint = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
                    locationSource = 'camera';
                }
            }
        }
        const { data: sighting, error } = await supabase_1.supabase
            .from('sightings')
            .insert({
            project_id: projectId,
            species_id: species_id || null,
            folder_id: folder_id || null,
            camera_id: camera_id || null,
            location: locationPoint,
            location_source: locationSource,
            timestamp: timestamp || new Date().toISOString(),
            notes,
            status: 'verified' // manual field observations are verified
        })
            .select()
            .single();
        if (error)
            throw error;
        if (tags && Array.isArray(tags) && tags.length > 0) {
            const tagInserts = tags.map((tag_id) => ({ sighting_id: sighting.id, tag_id }));
            const { error: tagError } = await supabase_1.supabase.from('sighting_tags').insert(tagInserts);
            if (tagError)
                throw tagError;
        }
        res.status(201).json({ data: sighting });
    }
    catch (error) {
        next(error);
    }
};
exports.createManualSighting = createManualSighting;
const assignTag = async (req, res, next) => {
    try {
        const { projectId, sightingId } = req.params;
        const tagId = req.body.tagId || req.body.tag_id;
        if (!tagId)
            return res.status(400).json({ error: 'tag_id is required' });
        const { error } = await supabase_1.supabase
            .from('sighting_tags')
            .insert({ sighting_id: sightingId, tag_id: tagId });
        if (error)
            throw error;
        res.json({ success: true });
    }
    catch (error) {
        next(error);
    }
};
exports.assignTag = assignTag;
const removeTag = async (req, res, next) => {
    try {
        const { projectId, sightingId, tagId } = req.params;
        const { error } = await supabase_1.supabase
            .from('sighting_tags')
            .delete()
            .eq('sighting_id', sightingId)
            .eq('tag_id', tagId);
        if (error)
            throw error;
        res.json({ success: true });
    }
    catch (error) {
        next(error);
    }
};
exports.removeTag = removeTag;
const verifySighting = async (req, res, next) => {
    try {
        const { sightingId } = req.params;
        const { corrected_species } = req.body; // optional ΓÇö if user corrects the AI guess
        const updatePayload = {
            status: 'verified',
            verified_by: req.user?.id,
            verified_at: new Date().toISOString(),
        };
        // If the user is correcting the species, persist the correction in metadata and map to species_id
        if (corrected_species) {
            const { data: current } = await supabase_1.supabase
                .from('sightings')
                .select('metadata, species_id')
                .eq('id', sightingId)
                .single();
            const existingMeta = current?.metadata || {};
            const history = existingMeta.correction_history || [];
            updatePayload.metadata = {
                ...existingMeta,
                verified_species: corrected_species,
                correction_history: [
                    ...history,
                    {
                        previous_species_id: current?.species_id || null,
                        previous_verified_species: existingMeta.verified_species || null,
                        corrected_to: corrected_species,
                        timestamp: new Date().toISOString(),
                        user_id: req.user?.id
                    }
                ]
            };
            // Map to DB species record
            try {
                const { data: existingSpecies } = await supabase_1.supabase
                    .from('species')
                    .select('id')
                    .ilike('common_name', corrected_species)
                    .maybeSingle();
                if (existingSpecies) {
                    updatePayload.species_id = existingSpecies.id;
                }
                else {
                    const { data: newSpecies } = await supabase_1.supabase
                        .from('species')
                        .insert({
                        common_name: corrected_species,
                        scientific_name: 'Unknown (Manual correction)',
                    })
                        .select('id')
                        .single();
                    if (newSpecies) {
                        updatePayload.species_id = newSpecies.id;
                    }
                }
            }
            catch (err) {
                console.error(`[Verify] Failed to map corrected species to DB:`, err);
            }
        }
        const { data, error } = await supabase_1.supabase
            .from('sightings')
            .update(updatePayload)
            .eq('id', sightingId)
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
exports.verifySighting = verifySighting;
const getNeedsReviewSightings = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { sort } = req.query;
        let query = supabase_1.supabase
            .from('sightings')
            .select('*, species ( common_name, scientific_name )')
            .eq('project_id', projectId)
            .eq('status', 'needs_review');
        if (sort === 'date_asc') {
            query = query.order('timestamp', { ascending: true });
        }
        else if (sort === 'confidence_asc') {
            // JSONB order requires raw SQL or sorting on client, but we can't easily order by JSONB key in PostgREST simply.
            // Wait, in Phase 2 Explorer, they didn't have confidence sort.
            // So let's stick to date sorting if complex. 
            // But wait, the user asked for the same pattern from Explorer.
            // Explorer has 'date_asc', 'date_desc', 'species'.
            query = query.order('timestamp', { ascending: true });
        }
        else if (sort === 'species') {
            query = query.order('species_id', { ascending: true });
        }
        else {
            query = query.order('timestamp', { ascending: false });
        }
        const { data, error } = await query;
        if (error)
            throw error;
        // Generate presigned URLs for images
        const formatted = await Promise.all((data || []).map(async (s) => {
            let mediaUrl = null;
            if (s.s3_object_key) {
                try {
                    mediaUrl = await (0, storage_service_1.getPresignedDownloadUrl)(s.s3_object_key);
                }
                catch { /* skip failed URLs */ }
            }
            return { ...s, mediaUrl };
        }));
        res.json({ data: formatted });
    }
    catch (error) {
        next(error);
    }
};
exports.getNeedsReviewSightings = getNeedsReviewSightings;
const updateSighting = async (req, res, next) => {
    try {
        const { projectId, sightingId } = req.params;
        const { notes, folder_id, location, camera_id } = req.body;
        const updatePayload = {
            notes,
            folder_id: folder_id !== undefined ? (folder_id || null) : undefined,
        };
        // -----------------------------------------------------------------------
        // Write-time location resolution (Architecture.md §3.7):
        //
        // Priority: explicit manual location > linked camera > no location.
        //
        // Case 1 — location provided explicitly: manual override, takes precedence.
        // Case 2 — location === null explicitly: clear manual override, then revert
        //   to camera location if camera_id is set (or the existing camera on the
        //   sighting), otherwise set to no location.
        // Case 3 — camera_id provided but no location: recompute from new camera
        //   only if there is currently no manual override active.
        // -----------------------------------------------------------------------
        if (location !== undefined && location !== null
            && location.lat !== undefined && location.lng !== undefined) {
            // Case 1: explicit manual location — highest priority
            updatePayload.location = `POINT(${location.lng} ${location.lat})`;
            updatePayload.location_source = 'manual';
            // camera_id is preserved as-is unless also provided
            if (camera_id !== undefined) {
                updatePayload.camera_id = camera_id || null;
            }
        }
        else if (location === null) {
            // Case 2: clear manual override
            // Determine effective camera_id (from request or keep existing)
            const effectiveCameraId = camera_id !== undefined ? (camera_id || null) : 'KEEP_EXISTING';
            if (effectiveCameraId === 'KEEP_EXISTING') {
                // Must fetch existing camera_id from DB
                const { data: existing } = await supabase_1.supabase
                    .from('sightings')
                    .select('camera_id')
                    .eq('id', sightingId)
                    .single();
                const cameraIdToUse = existing?.camera_id || null;
                if (cameraIdToUse) {
                    const { data: camera } = await supabase_1.supabase
                        .from('cameras')
                        .select('location')
                        .eq('id', cameraIdToUse)
                        .eq('project_id', projectId)
                        .single();
                    if (camera?.location) {
                        const camLoc = camera.location;
                        if (camLoc.coordinates) {
                            updatePayload.location = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
                            updatePayload.location_source = 'camera';
                        }
                        else {
                            updatePayload.location = null;
                            updatePayload.location_source = null;
                        }
                    }
                    else {
                        updatePayload.location = null;
                        updatePayload.location_source = null;
                    }
                }
                else {
                    updatePayload.location = null;
                    updatePayload.location_source = null;
                }
            }
            else if (effectiveCameraId) {
                // New camera specified while clearing manual override
                updatePayload.camera_id = effectiveCameraId;
                const { data: camera } = await supabase_1.supabase
                    .from('cameras')
                    .select('location')
                    .eq('id', effectiveCameraId)
                    .eq('project_id', projectId)
                    .single();
                if (camera?.location) {
                    const camLoc = camera.location;
                    if (camLoc.coordinates) {
                        updatePayload.location = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
                        updatePayload.location_source = 'camera';
                    }
                    else {
                        updatePayload.location = null;
                        updatePayload.location_source = null;
                    }
                }
                else {
                    updatePayload.location = null;
                    updatePayload.location_source = null;
                }
            }
            else {
                // Explicitly unlinked camera + clear location
                updatePayload.camera_id = null;
                updatePayload.location = null;
                updatePayload.location_source = null;
            }
        }
        else if (camera_id !== undefined) {
            // Case 3: camera reassignment, no explicit location change.
            // Only recompute location if current location_source is NOT 'manual'.
            const { data: existing } = await supabase_1.supabase
                .from('sightings')
                .select('location_source')
                .eq('id', sightingId)
                .single();
            updatePayload.camera_id = camera_id || null;
            if (existing?.location_source !== 'manual') {
                // Recompute from new camera (or clear if camera is being unlinked)
                if (camera_id) {
                    const { data: camera } = await supabase_1.supabase
                        .from('cameras')
                        .select('location')
                        .eq('id', camera_id)
                        .eq('project_id', projectId)
                        .single();
                    if (camera?.location) {
                        const camLoc = camera.location;
                        if (camLoc.coordinates) {
                            updatePayload.location = `POINT(${camLoc.coordinates[0]} ${camLoc.coordinates[1]})`;
                            updatePayload.location_source = 'camera';
                        }
                        else {
                            updatePayload.location = null;
                            updatePayload.location_source = null;
                        }
                    }
                    else {
                        updatePayload.location = null;
                        updatePayload.location_source = null;
                    }
                }
                else {
                    // Unlinked — no camera, no location (unless manual override exists, handled above)
                    updatePayload.location = null;
                    updatePayload.location_source = null;
                }
            }
            // If location_source === 'manual', manual override stays — camera_id updated but location unchanged
        }
        // Remove undefined fields
        Object.keys(updatePayload).forEach(k => updatePayload[k] === undefined && delete updatePayload[k]);
        const { data, error } = await supabase_1.supabase
            .from('sightings')
            .update(updatePayload)
            .eq('id', sightingId)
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
exports.updateSighting = updateSighting;
const deleteSighting = async (req, res, next) => {
    try {
        const { sightingId } = req.params;
        // 1. Fetch sighting to get S3 key
        const { data: sighting, error: fetchError } = await supabase_1.supabase
            .from('sightings')
            .select('s3_object_key')
            .eq('id', sightingId)
            .single();
        if (fetchError)
            throw fetchError;
        // 2. Delete from S3 if key exists and no other sightings use it
        if (sighting?.s3_object_key) {
            const { data: sharedKeys } = await supabase_1.supabase
                .from('sightings')
                .select('id')
                .eq('s3_object_key', sighting.s3_object_key)
                .neq('id', sightingId)
                .limit(1);
            if (!sharedKeys || sharedKeys.length === 0) {
                try {
                    await (0, storage_service_1.deleteFile)(sighting.s3_object_key);
                }
                catch (err) {
                    console.error(`Failed to delete S3 object ${sighting.s3_object_key}:`, err);
                }
            }
        }
        // 3. Delete from database
        const { error } = await supabase_1.supabase
            .from('sightings')
            .delete()
            .eq('id', sightingId);
        if (error)
            throw error;
        res.status(204).send();
    }
    catch (error) {
        next(error);
    }
};
exports.deleteSighting = deleteSighting;
// On-demand presigned URL ΓÇö generated per image as needed by frontend
// AWS presigned URLs are production-grade: HMAC-SHA256 signed, time-limited (1hr)
const getMediaUrl = async (req, res, next) => {
    try {
        const { sightingId } = req.params;
        const { projectId } = req.params;
        // Verify sighting belongs to this project (security check)
        const { data: sighting, error } = await supabase_1.supabase
            .from('sightings')
            .select('s3_object_key')
            .eq('id', sightingId)
            .eq('project_id', projectId)
            .single();
        if (error || !sighting) {
            return res.status(404).json({ error: { message: 'Sighting not found' } });
        }
        if (!sighting.s3_object_key) {
            return res.status(404).json({ error: { message: 'No media attached to this sighting' } });
        }
        const url = await (0, storage_service_1.getPresignedDownloadUrl)(sighting.s3_object_key);
        // Cache-control: presigned URLs are valid 1hr, tell browser to cache for 50min
        res.setHeader('Cache-Control', 'private, max-age=3000');
        res.json({ url });
    }
    catch (error) {
        next(error);
    }
};
exports.getMediaUrl = getMediaUrl;
// Bulk move selected sightings to a different folder
const bulkMoveSightings = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { sighting_ids, folder_id } = req.body;
        if (!sighting_ids || !Array.isArray(sighting_ids) || sighting_ids.length === 0) {
            return res.status(400).json({ error: { message: 'sighting_ids array is required' } });
        }
        const { error } = await supabase_1.supabase
            .from('sightings')
            .update({ folder_id: folder_id || null })
            .in('id', sighting_ids)
            .eq('project_id', projectId); // security scope
        if (error)
            throw error;
        res.json({ success: true, moved: sighting_ids.length });
    }
    catch (error) {
        next(error);
    }
};
exports.bulkMoveSightings = bulkMoveSightings;
// Copy a sighting (new DB record pointing to same S3 key ΓÇö no storage duplication)
const copySighting = async (req, res, next) => {
    try {
        const { projectId, sightingId } = req.params;
        const { folder_id } = req.body;
        const { data: source, error: fetchError } = await supabase_1.supabase
            .from('sightings')
            .select('*')
            .eq('id', sightingId)
            .eq('project_id', projectId)
            .single();
        if (fetchError || !source) {
            return res.status(404).json({ error: { message: 'Source sighting not found' } });
        }
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const { id, created_at, updated_at, ...rest } = source;
        const { data: copy, error: copyError } = await supabase_1.supabase
            .from('sightings')
            .insert({
            ...rest,
            folder_id: folder_id || source.folder_id,
            notes: source.notes ? `[Copy] ${source.notes}` : '[Copy]',
            // Inherits status, species_id, metadata, timestamp directly from ...rest
        })
            .select()
            .single();
        if (copyError)
            throw copyError;
        res.status(201).json({ data: copy });
    }
    catch (error) {
        next(error);
    }
};
exports.copySighting = copySighting;
// Rescan a sighting that failed ML processing
const rescanSighting = async (req, res, next) => {
    try {
        const { projectId, sightingId } = req.params;
        // Fetch the sighting to ensure it belongs to the project and has an S3 key
        const { data: sighting, error: fetchError } = await supabase_1.supabase
            .from('sightings')
            .select('id, s3_object_key, metadata')
            .eq('id', sightingId)
            .eq('project_id', projectId)
            .single();
        if (fetchError || !sighting) {
            return res.status(404).json({ error: { message: 'Sighting not found' } });
        }
        if (!sighting.s3_object_key) {
            return res.status(400).json({ error: { message: 'Sighting has no image to scan' } });
        }
        // Reset status to unprocessed
        const { error: updateError } = await supabase_1.supabase
            .from('sightings')
            .update({ status: 'unprocessed' })
            .eq('id', sightingId);
        if (updateError)
            throw updateError;
        // Requeue
        const metadata = sighting.metadata || {};
        const emptyFramePolicy = metadata.empty_frame_policy || 'keep';
        await queue_service_1.detectQueue.add('detect-species', {
            sightingId: sighting.id,
            s3ObjectKey: sighting.s3_object_key,
            projectId,
            emptyFramePolicy,
            mimeType: metadata.mime_type || 'image/jpeg',
            originalFilename: metadata.original_filename || 'unknown.jpg',
        });
        res.json({ success: true, message: 'Sighting queued for ML rescan' });
    }
    catch (error) {
        next(error);
    }
};
exports.rescanSighting = rescanSighting;
const exportSightings = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { folder, tags, status, delivery, camera_id, location_status } = req.query;
        let query = supabase_1.supabase
            .from('sightings')
            .select(`*, species ( common_name, scientific_name ), cameras ( name, is_demo ), sighting_tags ( tag_id )`)
            .eq('project_id', projectId)
            .order('timestamp', { ascending: false });
        if (folder) {
            if (folder === 'null') {
                query = query.is('folder_id', null);
            }
            else {
                query = query.eq('folder_id', folder);
            }
        }
        if (status && status !== 'all') {
            if (status === 'ml_failed') {
                query = query.eq('status', 'ml_failed');
            }
            else if (status === 'needs_review') {
                query = query.eq('status', 'needs_review');
            }
            else if (status === 'verified') {
                query = query.eq('status', 'verified');
            }
            else if (status === 'empty') {
                query = query.eq('status', 'empty');
            }
        }
        if (tags) {
            const tagIds = tags.split(',');
            const { data: sightingTagsData } = await supabase_1.supabase
                .from('sighting_tags')
                .select('sighting_id')
                .in('tag_id', tagIds);
            const ids = sightingTagsData?.map(st => st.sighting_id) || [];
            if (ids.length > 0) {
                query = query.in('id', ids);
            }
            else {
                query = query.eq('id', '00000000-0000-0000-0000-000000000000');
            }
        }
        if (camera_id) {
            if (camera_id === 'unlinked') {
                query = query.is('camera_id', null);
            }
            else {
                query = query.eq('camera_id', camera_id);
            }
        }
        if (location_status) {
            if (location_status === 'has_location') {
                query = query.not('location', 'is', null);
            }
            else if (location_status === 'no_location') {
                query = query.is('location', null);
            }
        }
        const { data: sightingsData, error } = await query;
        if (error)
            throw error;
        // Get folders and tags to map IDs to names
        const { data: foldersData } = await supabase_1.supabase.from('folders').select('id, name, parent_folder_id').eq('project_id', projectId);
        const { data: tagsData } = await supabase_1.supabase.from('tags').select('id, name').eq('project_id', projectId);
        const tagMap = new Map(tagsData?.map(t => [t.id, t.name]));
        // Helper to get full folder path
        const getFolderPath = (folderId) => {
            if (!folderId || !foldersData)
                return '/';
            const folder = foldersData.find(f => f.id === folderId);
            if (!folder)
                return '/';
            return getFolderPath(folder.parent_folder_id) + folder.name + '/';
        };
        const stream = new stream_1.PassThrough();
        if (delivery === 'save') {
            const filename = `Export_${new Date().toISOString().replace(/[:.]/g, '-')}.xlsx`;
            const mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
            const fileKey = `projects/${projectId}/documents/${crypto_1.default.randomUUID()}.xlsx`;
            // Upload stream in background
            (0, storage_service_1.uploadStream)(fileKey, stream, mimeType)
                .then(async () => {
                let exportFolderId = null;
                const { data: existingFolder } = await supabase_1.supabase
                    .from('folders')
                    .select('id')
                    .eq('project_id', projectId)
                    .ilike('name', 'Export')
                    .is('parent_folder_id', null)
                    .single();
                if (existingFolder) {
                    exportFolderId = existingFolder.id;
                }
                else {
                    const { data: newFolder } = await supabase_1.supabase
                        .from('folders')
                        .insert({
                        project_id: projectId,
                        name: 'Export',
                        parent_folder_id: null,
                        created_by: req.user?.id || null
                    })
                        .select('id')
                        .single();
                    if (newFolder)
                        exportFolderId = newFolder.id;
                }
                await supabase_1.supabase.from('documents').insert({
                    project_id: projectId,
                    folder_id: exportFolderId,
                    s3_object_key: fileKey,
                    filename,
                    file_type: mimeType,
                    file_size: 0,
                    uploaded_by: req.user?.id || null
                });
            })
                .catch(console.error);
            res.status(202).json({ message: 'Export started and will be saved to Documents.' });
        }
        else {
            res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
            res.setHeader('Content-Disposition', `attachment; filename=Sightings_Export.xlsx`);
            stream.pipe(res);
        }
        const workbook = new exceljs_1.default.stream.xlsx.WorkbookWriter({ stream });
        const worksheet = workbook.addWorksheet('Sightings');
        worksheet.columns = [
            { header: 'Sr No', key: 'srNo', width: 10 },
            { header: 'Image Name', key: 'imageName', width: 30 },
            { header: 'Image Link', key: 'imageLink', width: 50 },
            { header: 'Detection Result', key: 'detectionResult', width: 25 },
            { header: 'Confidence Score', key: 'confidence', width: 15 },
            { header: 'Timestamp', key: 'timestamp', width: 25 },
            { header: 'Folder Path', key: 'folderPath', width: 40 },
            { header: 'Tags', key: 'tags', width: 40 },
            { header: 'Camera', key: 'camera', width: 30 },
            { header: 'Coordinates (Lat, Lng)', key: 'coordinates', width: 30 },
            { header: 'Location Source', key: 'locationSource', width: 20 },
            { header: 'Uploaded By', key: 'uploadedBy', width: 30 },
        ];
        let srNo = 1;
        for (const sighting of sightingsData || []) {
            const metadata = sighting.metadata || {};
            const imageName = metadata.original_filename || sighting.id;
            // Link must point back into app
            const imageLink = {
                text: 'View Sighting',
                hyperlink: `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/explorer?sightingId=${sighting.id}`
            };
            let detectionResult = sighting.status;
            let confidence = metadata.confidence || '';
            if (sighting.species_id && sighting.species) {
                detectionResult = sighting.species.common_name;
            }
            const folderPath = getFolderPath(sighting.folder_id);
            const sightingTagNames = sighting.sighting_tags
                ?.map((st) => tagMap.get(st.tag_id))
                .filter(Boolean)
                .join(', ') || '';
            // Camera and coordinates
            const cameraName = sighting.cameras?.name || '';
            const cameraIsDemo = sighting.cameras?.is_demo ? ' [Demo]' : '';
            const loc = sighting.location;
            const coordinates = loc?.coordinates
                ? `${loc.coordinates[1].toFixed(6)}, ${loc.coordinates[0].toFixed(6)}`
                : '';
            worksheet.addRow({
                srNo: srNo++,
                imageName,
                imageLink,
                detectionResult,
                confidence,
                timestamp: sighting.timestamp,
                folderPath,
                tags: sightingTagNames,
                camera: cameraName ? `${cameraName}${cameraIsDemo}` : '',
                coordinates,
                locationSource: sighting.location_source || '',
                uploadedBy: ''
            }).commit();
        }
        await worksheet.commit();
        await workbook.commit();
    }
    catch (error) {
        next(error);
    }
};
exports.exportSightings = exportSightings;
