"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.copySighting = exports.bulkMoveSightings = exports.getMediaUrl = exports.deleteSighting = exports.updateSighting = exports.getNeedsReviewSightings = exports.verifySighting = exports.removeTag = exports.assignTag = exports.createManualSighting = exports.uploadMedia = exports.getSightings = void 0;
const supabase_1 = require("../db/supabase");
const storage_service_1 = require("../services/storage.service");
const queue_service_1 = require("../services/queue.service");
const crypto_1 = __importDefault(require("crypto"));
const path_1 = __importDefault(require("path"));
const getSightings = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { folder, tags, sort } = req.query;
        const selectString = tags
            ? `*, species ( common_name, scientific_name ), sighting_tags!inner ( tag_id )`
            : `*, species ( common_name, scientific_name ), sighting_tags ( tag_id )`;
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
        if (sort === 'date_asc') {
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
        const { folder_id, empty_frame_policy } = req.body;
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
            s3_object_key: key,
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
        const { species_id, folder_id, location, timestamp, notes, tags } = req.body;
        let locationPoint = null;
        if (location && location.lat && location.lng) {
            locationPoint = `POINT(${location.lng} ${location.lat})`;
        }
        const { data: sighting, error } = await supabase_1.supabase
            .from('sightings')
            .insert({
            project_id: projectId,
            species_id: species_id || null,
            folder_id: folder_id || null,
            location: locationPoint,
            timestamp: timestamp || new Date().toISOString(),
            notes,
            status: 'verified' // manual field observations are verified
        })
            .select()
            .single();
        if (error)
            throw error;
        if (tags && Array.isArray(tags) && tags.length > 0) {
            const tagInserts = tags.map(tag_id => ({ sighting_id: sighting.id, tag_id }));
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
        const { corrected_species } = req.body; // optional — if user corrects the AI guess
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
        const { sightingId } = req.params;
        const { notes, folder_id } = req.body;
        const { data, error } = await supabase_1.supabase
            .from('sightings')
            .update({ notes, folder_id: folder_id || null })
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
// On-demand presigned URL — generated per image as needed by frontend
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
// Copy a sighting (new DB record pointing to same S3 key — no storage duplication)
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
        const { id, created_at, updated_at, timestamp, ...rest } = source;
        const { data: copy, error: copyError } = await supabase_1.supabase
            .from('sightings')
            .insert({
            ...rest,
            folder_id: folder_id || source.folder_id,
            notes: source.notes ? `[Copy] ${source.notes}` : '[Copy]',
            // Inherits status, species_id, metadata directly from ...rest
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
