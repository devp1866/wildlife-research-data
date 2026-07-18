import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const getTags = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { data, error } = await supabase
      .from('tags')
      .select('*')
      .eq('project_id', projectId)
      .order('name');
      
    if (error) throw error;
    res.json({ data });
  } catch (error) {
    next(error);
  }
};

export const createTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { name, color } = req.body;
    
    const { data, error } = await supabase
      .from('tags')
      .insert({ project_id: projectId, name, color: color || '#B5720B' })
      .select()
      .single();
      
    if (error) throw error;
    res.status(201).json({ data });
  } catch (error) {
    next(error);
  }
};

export const updateTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, tagId } = req.params;
    const { name, color } = req.body;
    
    const { data, error } = await supabase
      .from('tags')
      .update({ name, color, updated_at: new Date().toISOString() })
      .eq('id', tagId)
      .eq('project_id', projectId)
      .select()
      .single();
      
    if (error) throw error;
    res.json({ data });
  } catch (error) {
    next(error);
  }
};

export const deleteTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, tagId } = req.params;
    const { error } = await supabase
      .from('tags')
      .delete()
      .eq('id', tagId)
      .eq('project_id', projectId);
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};
