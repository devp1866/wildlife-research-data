import { Response, NextFunction } from 'express';
import { supabase } from '../../db/supabase';
import { AuthenticatedRequest } from '../../middleware/auth.middleware';
import { assertResourceInProject } from '../../utils/security';

export const assignTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const tagId = req.body.tagId || req.body.tag_id;
    
    if (!tagId) return res.status(400).json({ error: 'tag_id is required' });

    await Promise.all([
      assertResourceInProject('sightings', sightingId, projectId, 'Sighting'),
      assertResourceInProject('tags', tagId, projectId, 'Tag'),
    ]);

    const { error } = await supabase
      .from('sighting_tags')
      .insert({ sighting_id: sightingId, tag_id: tagId });
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

export const removeTag = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId, tagId } = req.params;

    await Promise.all([
      assertResourceInProject('sightings', sightingId, projectId, 'Sighting'),
      assertResourceInProject('tags', tagId, projectId, 'Tag'),
    ]);

    const { error } = await supabase
      .from('sighting_tags')
      .delete()
      .eq('sighting_id', sightingId)
      .eq('tag_id', tagId);
      
    if (error) throw error;
    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};

// Bulk tag sightings (assign or remove tags across selected sightings)
export const bulkTagSightings = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { sighting_ids, tag_ids, action = 'add' } = req.body;

    if (!Array.isArray(sighting_ids) || sighting_ids.length === 0) {
      return res.status(400).json({ error: { message: 'sighting_ids must be a non-empty array' } });
    }
    if (!Array.isArray(tag_ids) || tag_ids.length === 0) {
      return res.status(400).json({ error: { message: 'tag_ids must be a non-empty array' } });
    }

    // Security check: ensure all sightings AND tags belong to this projectId
    const [{ data: validSightings, error: scopeErr }, { data: validTags, error: tagScopeErr }] = await Promise.all([
      supabase.from('sightings').select('id').eq('project_id', projectId).in('id', sighting_ids),
      supabase.from('tags').select('id').eq('project_id', projectId).in('id', tag_ids),
    ]);

    if (scopeErr) throw scopeErr;
    if (tagScopeErr) throw tagScopeErr;
    const validIds = new Set((validSightings || []).map((s: { id: string }) => s.id));
    const scopedSightingIds = sighting_ids.filter(id => validIds.has(id));
    const validTagIds = new Set((validTags || []).map((t: { id: string }) => t.id));
    const scopedTagIds = tag_ids.filter((id: string) => validTagIds.has(id));

    if (scopedSightingIds.length === 0) {
      return res.status(404).json({ error: { message: 'No valid sightings found for this project' } });
    }
    if (scopedTagIds.length === 0) {
      return res.status(404).json({ error: { message: 'No valid tags found for this project' } });
    }

    if (action === 'remove') {
      const { error: delErr } = await supabase
        .from('sighting_tags')
        .delete()
        .in('sighting_id', scopedSightingIds)
        .in('tag_id', scopedTagIds);

      if (delErr) throw delErr;
      return res.json({ success: true, count: scopedSightingIds.length, action: 'remove' });
    } else {
      // action === 'add'
      const rowsToInsert: { sighting_id: string; tag_id: string }[] = [];
      for (const sId of scopedSightingIds) {
        for (const tId of scopedTagIds) {
          rowsToInsert.push({ sighting_id: sId, tag_id: tId });
        }
      }

      const { error: insErr } = await supabase
        .from('sighting_tags')
        .upsert(rowsToInsert, { onConflict: 'sighting_id,tag_id', ignoreDuplicates: true });

      if (insErr) throw insErr;
      return res.json({ success: true, count: scopedSightingIds.length, action: 'add' });
    }
  } catch (error) {
    next(error);
  }
};
