"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteFolder = exports.updateFolder = exports.createFolder = exports.getFolderCounts = exports.getFolders = void 0;
const supabase_1 = require("../db/supabase");
const storage_service_1 = require("../services/storage.service");
// Recursively builds the folder tree from a flat list
const buildTree = (folders, parentId = null) => {
    return folders
        .filter(f => f.parent_folder_id === parentId)
        .map(f => ({ ...f, children: buildTree(folders, f.id) }));
};
const getFolders = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { data, error } = await supabase_1.supabase
            .from('folders')
            .select('*')
            .eq('project_id', projectId)
            .order('name');
        if (error)
            throw error;
        const tree = buildTree(data);
        res.json({ data: tree, flatList: data });
    }
    catch (error) {
        next(error);
    }
};
exports.getFolders = getFolders;
const getFolderCounts = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        // Fetch only folder_id and status to calculate counts efficiently
        const { data, error } = await supabase_1.supabase
            .from('sightings')
            .select('folder_id, status')
            .eq('project_id', projectId);
        if (error)
            throw error;
        const counts = {};
        data?.forEach(s => {
            const fId = s.folder_id || 'root';
            if (!counts[fId]) {
                counts[fId] = { total: 0, needs_review: 0, verified: 0 };
            }
            counts[fId].total++;
            if (s.status === 'needs_review')
                counts[fId].needs_review++;
            if (s.status === 'verified')
                counts[fId].verified++;
        });
        res.json({ data: counts });
    }
    catch (error) {
        next(error);
    }
};
exports.getFolderCounts = getFolderCounts;
const createFolder = async (req, res, next) => {
    try {
        const { projectId } = req.params;
        const { name, parent_folder_id, parent_id } = req.body;
        const parentFolderId = parent_folder_id || parent_id || null;
        const { data, error } = await supabase_1.supabase
            .from('folders')
            .insert({
            project_id: projectId,
            name,
            parent_folder_id: parentFolderId,
            created_by: req.user?.id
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
exports.createFolder = createFolder;
const updateFolder = async (req, res, next) => {
    try {
        const { projectId, folderId } = req.params;
        const { name, parent_folder_id } = req.body;
        const { data, error } = await supabase_1.supabase
            .from('folders')
            .update({ name, parent_folder_id: parent_folder_id || null, updated_at: new Date().toISOString() })
            .eq('id', folderId)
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
exports.updateFolder = updateFolder;
// Recursively collect all folder IDs in a subtree
async function getAllSubFolderIds(projectId, folderId) {
    const { data: children } = await supabase_1.supabase
        .from('folders')
        .select('id')
        .eq('project_id', projectId)
        .eq('parent_folder_id', folderId);
    const ids = [folderId];
    if (children && children.length > 0) {
        for (const child of children) {
            const subIds = await getAllSubFolderIds(projectId, child.id);
            ids.push(...subIds);
        }
    }
    return ids;
}
const deleteFolder = async (req, res, next) => {
    try {
        const { projectId, folderId } = req.params;
        // Step 1: Get all folder IDs in subtree (the folder + all sub-folders)
        const allFolderIds = await getAllSubFolderIds(projectId, folderId);
        // Step 2: Find all sightings in those folders
        const { data: sightings, error: sightingsError } = await supabase_1.supabase
            .from('sightings')
            .select('id, s3_object_key')
            .eq('project_id', projectId)
            .in('folder_id', allFolderIds);
        if (sightingsError)
            throw sightingsError;
        // Step 3: Delete S3 objects for each sighting
        if (sightings && sightings.length > 0) {
            await Promise.allSettled(sightings
                .filter(s => s.s3_object_key)
                .map(s => (0, storage_service_1.deleteFile)(s.s3_object_key)));
            // Step 4: Delete sighting records
            await supabase_1.supabase
                .from('sightings')
                .delete()
                .in('id', sightings.map(s => s.id));
        }
        // Step 5: Delete sub-folders (children first, then parent)
        const reversedFolderIds = [...allFolderIds].reverse();
        for (const id of reversedFolderIds) {
            await supabase_1.supabase.from('folders').delete().eq('id', id);
        }
        res.json({ success: true, deleted_sightings: sightings?.length || 0 });
    }
    catch (error) {
        next(error);
    }
};
exports.deleteFolder = deleteFolder;
