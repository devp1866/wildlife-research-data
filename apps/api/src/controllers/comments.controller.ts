import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { assertResourceInProject, assertValidUuid } from '../utils/security';

export const getComments = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    await assertResourceInProject('sightings', sightingId, projectId, 'Sighting');

    const { data, error } = await supabase
      .from('sighting_comments')
      .select('*, user:users(id, email, full_name)')
      .eq('sighting_id', sightingId)
      .order('created_at', { ascending: true });

    if (error) throw error;

    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const createComment = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId } = req.params;
    const { body } = req.body;
    const userId = req.user.id;

    if (typeof body !== 'string' || !body.trim() || body.length > 5000) {
      res.status(400).json({ error: { message: 'Comment body is required (max 5000 chars)' } });
      return;
    }

    await assertResourceInProject('sightings', sightingId, projectId, 'Sighting');

    const { data, error } = await supabase
      .from('sighting_comments')
      .insert({
        sighting_id: sightingId,
        user_id: userId,
        body: body.trim()
      })
      .select('*, user:users(id, email, full_name)')
      .single();

    if (error) throw error;

    res.status(201).json(data);
  } catch (error) {
    next(error);
  }
};

export const updateComment = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId, commentId } = req.params;
    const { body } = req.body;
    const userId = req.user.id;

    assertValidUuid(commentId, 'commentId');
    await assertResourceInProject('sightings', sightingId, projectId, 'Sighting');

    if (typeof body !== 'string' || !body.trim() || body.length > 5000) {
      res.status(400).json({ error: { message: 'Comment body is required (max 5000 chars)' } });
      return;
    }

    // Only the author can update their comment within the scoped sighting
    const { data, error } = await supabase
      .from('sighting_comments')
      .update({ body: body.trim(), updated_at: new Date().toISOString() })
      .eq('id', commentId)
      .eq('sighting_id', sightingId)
      .eq('user_id', userId)
      .select('*, user:users(id, email, full_name)')
      .single();

    if (error || !data) {
      res.status(404).json({ error: { message: 'Comment not found or unauthorized' } });
      return;
    }

    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const deleteComment = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, sightingId, commentId } = req.params;
    const userId = req.user.id;

    assertValidUuid(commentId, 'commentId');
    await assertResourceInProject('sightings', sightingId, projectId, 'Sighting');

    const { error } = await supabase
      .from('sighting_comments')
      .delete()
      .eq('id', commentId)
      .eq('sighting_id', sightingId)
      .eq('user_id', userId);

    if (error) throw error;

    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
