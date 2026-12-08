import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { deleteFile } from '../services/storage.service';
import { assertResourceInProject, assertValidUuid } from '../utils/security';

// Recursively builds the folder tree from a flat list
const buildTree = (folders: any[], parentId: string | null = null): any[] => {
  return folders
    .filter(f => f.parent_folder_id === parentId)
    .map(f => ({ ...f, children: buildTree(folders, f.id) }));
};

export const getFolders = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { data, error } = await supabase
      .from('folders')
      .select('*')
      .eq('project_id', projectId)
      .order('name');
    
    if (error) throw error;
    
    const tree = buildTree(data);
    res.json({ data: tree, flatList: data });
  } catch (error) {
    next(error);
  }
};

export const getFolderCounts = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    
    // Fetch only folder_id and status to calculate counts efficiently
    const { data, error } = await supabase
      .from('sightings')
      .select('folder_id, status')
      .eq('project_id', projectId);
      
    if (error) throw error;

    const counts: Record<string, { total: number, needs_review: number, verified: number }> = {};
    
    data?.forEach(s => {
      const fId = s.folder_id || 'root';
      if (!counts[fId]) {
        counts[fId] = { total: 0, needs_review: 0, verified: 0 };
      }
      counts[fId].total++;
      if (s.status === 'needs_review') counts[fId].needs_review++;
      if (s.status === 'verified') counts[fId].verified++;
    });

    res.json({ data: counts });
  } catch (error) {
    next(error);
  }
};

export const createFolder = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { name, parent_folder_id, parent_id } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Folder name is required.' });
    }

    const rawParent = parent_folder_id || parent_id;
    const parentFolderId = (typeof rawParent === 'string' && rawParent.trim() !== '' && rawParent !== 'null' && rawParent !== 'undefined') ? rawParent.trim() : null;
    if (parentFolderId) {
      await assertResourceInProject('folders', parentFolderId, projectId, 'Parent folder');
    }
    
    const { data, error } = await supabase
      .from('folders')
      .insert({ 
        project_id: projectId, 
        name: name.trim(), 
        parent_folder_id: parentFolderId,
        created_by: req.user?.id 
      })
      .select()
      .single();
      
    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'CONFLICT_DUPLICATE', message: 'A folder with this name already exists in this location.' });
      }
      throw error;
    }
    res.status(201).json({ data });
  } catch (error) {
    next(error);
  }
};

export const updateFolder = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, folderId } = req.params;
    assertValidUuid(folderId, 'folderId');
    const { name, parent_folder_id, version } = req.body;

    if (parent_folder_id) {
      if (parent_folder_id === folderId) {
        return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'A folder cannot be its own parent.' });
      }
      await assertResourceInProject('folders', parent_folder_id, projectId, 'Parent folder');
    }
    
    const updatePayload: Record<string, unknown> = {
      name,
      parent_folder_id: parent_folder_id || null,
      updated_at: new Date().toISOString()
    };

    if (version !== undefined) {
      updatePayload.version = Number(version) + 1;
    }

    let query = supabase
      .from('folders')
      .update(updatePayload)
      .eq('id', folderId)
      .eq('project_id', projectId);

    if (version !== undefined) {
      query = query.eq('version', version);
    }

    const { data, error } = await query.select();
      
    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'CONFLICT_DUPLICATE', message: 'A folder with this name already exists in this location.' });
      }
      throw error;
    }

    if (version !== undefined && (!data || data.length === 0)) {
      return res.status(409).json({ error: 'CONFLICT_STALE_VERSION', message: 'This folder was changed by someone else. Please refresh.' });
    }

    res.json({ data: data?.[0] });
  } catch (error) {
    next(error);
  }
};

// Recursively collect all folder IDs in a subtree
async function getAllSubFolderIds(projectId: string, folderId: string): Promise<string[]> {
  const { data: children } = await supabase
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

export const deleteFolder = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, folderId } = req.params;
    
    // Step 1: Get all folder IDs in subtree (the folder + all sub-folders)
    const allFolderIds = await getAllSubFolderIds(projectId, folderId);
    
    // Step 2: Find all sightings in those folders
    const { data: sightings, error: sightingsError } = await supabase
      .from('sightings')
      .select('id, s3_object_key')
      .eq('project_id', projectId)
      .in('folder_id', allFolderIds);
    
    if (sightingsError) throw sightingsError;
    
    // Step 3: Run the transactional cascade delete in Postgres
    const { data: rpcData, error: rpcError } = await supabase.rpc('delete_folder_cascade_rpc', {
      p_folder_id: folderId,
      p_project_id: projectId
    });

    if (rpcError) throw rpcError;

    // Step 4: Delete S3 objects for each sighting (fire-and-forget or await allSettled)
    // Doing this AFTER the DB transaction succeeds ensures we don't accidentally
    // delete images from S3 if the DB delete fails partway.
    if (sightings && sightings.length > 0) {
      await Promise.allSettled(
        sightings
          .filter(s => s.s3_object_key)
          .map(s => deleteFile(s.s3_object_key))
      );
    }
      
    res.json({ success: true, deleted_sightings: rpcData?.deleted_count || 0 });
  } catch (error) {
    next(error);
  }
};
