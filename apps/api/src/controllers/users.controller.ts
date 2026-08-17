import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const syncUser = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user.id;
    const email = req.user.email || '';
    const fullName = req.user.user_metadata?.full_name || '';

    // Upsert into public.users — ONLY syncs profile, does NOT auto-accept invitations.
    // Invitation acceptance is always explicit via POST /invitations/:id/accept
    const { error: upsertError } = await supabase
      .from('users')
      .upsert({ id: userId, email, full_name: fullName });

    if (upsertError) throw upsertError;

    res.json({ success: true });
  } catch (error) {
    next(error);
  }
};
