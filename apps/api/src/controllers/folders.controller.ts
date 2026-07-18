import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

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

export const createFolder = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { name, parent_folder_id } = req.body;
    
    const { data, error } = await supabase
      .from('folders')
      .insert({ 
        project_id: projectId, 
        name, 
        parent_folder_id: parent_folder_id || null,
        created_by: req.user?.id 
      })
      .select()
      .single();
      
    if (error) throw error;
    res.status(201).json({ data });
  } catch (error) {
    next(error);
  }
};

export const updateFolder = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, folderId } = req.params;
    const { name, parent_folder_id } = req.body;
    
    const { data, error } = await supabase
      .from('folders')
      .update({ name, parent_folder_id: parent_folder_id || null, updated_at: new Date().toISOString() })
      .eq('id', folderId)
      .eq('project_id', projectId) // ensure scoped
      .select()
      .single();
      
    if (error) throw error;
    res.json({ data });
  } catch (error) {
    next(error);
  }
};

export const deleteFolder = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, folderId } = req.params;
    const { error } = await supabase
      .from('folders')
      .delete()
      .eq('id', folderId)
      .eq('project_id', projectId);
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};
