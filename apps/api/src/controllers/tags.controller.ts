import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { assertResourceInProject, assertValidUuid } from '../utils/security';

export const getTags = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { data, error } = await supabase
      .from('tags')
      .select('*')
      .eq('project_id', projectId)
      .order('name');
      
    if (error) throw error;
    res.json(data); // Return array directly — consistent with other list endpoints
  } catch (error) {
    next(error);
  }
};

// Returns how many sightings currently use a specific tag (for delete confirmation UI)
export const getSightingCountForTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, tagId } = req.params;
    await assertResourceInProject('tags', tagId, projectId, 'Tag');
    const { count, error } = await supabase
      .from('sighting_tags')
      .select('sighting_id', { count: 'exact', head: true })
      .eq('tag_id', tagId);
    if (error) throw error;
    res.json({ count: count ?? 0 });
  } catch (error) {
    next(error);
  }
};


export const createTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { name, color } = req.body;

    if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) {
      return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Tag name is required (max 80 characters).' } });
    }
    
    const { data, error } = await supabase
      .from('tags')
      .insert({ project_id: projectId, name: name.trim(), color: color || '#B5720B' })
      .select()
      .single();
      
    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'CONFLICT_DUPLICATE', message: 'A tag with this name already exists in this project.' });
      }
      throw error;
    }
    res.status(201).json({ data });
  } catch (error) {
    next(error);
  }
};

export const updateTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, tagId } = req.params;
    assertValidUuid(tagId, 'tagId');
    const { name, color, version } = req.body;
    
    const updatePayload: Record<string, unknown> = {
      name,
      color,
      updated_at: new Date().toISOString()
    };

    if (version !== undefined) {
      updatePayload.version = Number(version) + 1;
    }

    let query = supabase
      .from('tags')
      .update(updatePayload)
      .eq('id', tagId)
      .eq('project_id', projectId);

    if (version !== undefined) {
      query = query.eq('version', version);
    }

    const { data, error } = await query.select();
      
    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'CONFLICT_DUPLICATE', message: 'A tag with this name already exists in this project.' });
      }
      throw error;
    }

    if (version !== undefined && (!data || data.length === 0)) {
      return res.status(409).json({ error: 'CONFLICT_STALE_VERSION', message: 'This tag was changed by someone else. Please refresh.' });
    }

    res.json({ data: data?.[0] });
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
