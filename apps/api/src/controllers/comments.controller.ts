import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const getComments = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { sightingId } = req.params;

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
    const { sightingId } = req.params;
    const { body } = req.body;
    const userId = req.user.id;

    if (!body || !body.trim()) {
      res.status(400).json({ error: { message: 'Comment body is required' } });
      return;
    }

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
    const { commentId } = req.params;
    const { body } = req.body;
    const userId = req.user.id;

    if (!body || !body.trim()) {
      res.status(400).json({ error: { message: 'Comment body is required' } });
      return;
    }

    // Only the author can update their comment
    const { data, error } = await supabase
      .from('sighting_comments')
      .update({ body: body.trim(), updated_at: new Date().toISOString() })
      .eq('id', commentId)
      .eq('user_id', userId)
      .select('*, user:users(id, email, full_name)')
      .single();

    if (error) throw error;

    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const deleteComment = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { commentId } = req.params;
    const userId = req.user.id;

    // Only the author can delete their comment
    // (A full RBAC implementation might also allow project admins to delete any comment,
    // but for simplicity we restrict it to the author here)
    const { error } = await supabase
      .from('sighting_comments')
      .delete()
      .eq('id', commentId)
      .eq('user_id', userId);

    if (error) throw error;

    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
