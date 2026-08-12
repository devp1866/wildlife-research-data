import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

export const syncUser = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userId = req.user.id;
    const email = req.user.email || '';
    const fullName = req.user.user_metadata?.full_name || '';

    // Upsert into public.users
    const { error: upsertError } = await supabase
      .from('users')
      .upsert({ id: userId, email, full_name: fullName });

    if (upsertError) throw upsertError;

    // Check for pending invitations
    const { data: pendingInvites, error: invitesError } = await supabase
      .from('invitations')
      .select('*')
      .eq('email', email)
      .eq('status', 'pending');

    if (invitesError) throw invitesError;

    const acceptedProjects = [];

    if (pendingInvites && pendingInvites.length > 0) {
      for (const invite of pendingInvites) {
        // Insert into project_members
        const { error: memberError } = await supabase
          .from('project_members')
          .insert({
            project_id: invite.project_id,
            user_id: userId,
            role: invite.role,
          });

        // Update invitation status
        if (!memberError) {
          await supabase
            .from('invitations')
            .update({ status: 'accepted', accepted_at: new Date().toISOString() })
            .eq('id', invite.id);
            
          acceptedProjects.push(invite.project_id);
        }
      }
    }

    res.json({ success: true, acceptedProjects });
  } catch (error) {
    next(error);
  }
};
