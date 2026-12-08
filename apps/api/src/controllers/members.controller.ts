import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { checkLockoutGuardrail } from './permissions.controller';
import { assertValidUuid, canManageTargetRole } from '../utils/security';

export const getMembers = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;

    const { data, error } = await supabase
      .from('project_members')
      .select('*, user:users(id, email, full_name)')
      .eq('project_id', projectId);

    if (error) throw error;

    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const updateMemberRole = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, userId } = req.params;
    assertValidUuid(userId, 'userId');
    const { role } = req.body;

    if (!['admin', 'project_lead', 'researcher', 'viewer'].includes(role)) {
      res.status(400).json({ error: { message: 'Invalid role' } });
      return;
    }

    if (!canManageTargetRole(req.userRole, role)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Insufficient privileges to assign this role' } });
      return;
    }

    const { data: existingTarget } = await supabase
      .from('project_members')
      .select('role')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!existingTarget) {
      res.status(404).json({ error: { message: 'Member not found in this project' } });
      return;
    }

    if (!canManageTargetRole(req.userRole, existingTarget.role)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only an admin can change the role of another admin' } });
      return;
    }

    await checkLockoutGuardrail(projectId, { roleChanges: { [userId]: role } });

    const { data, error } = await supabase
      .from('project_members')
      .update({ role, updated_at: new Date().toISOString() })
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw error;

    await supabase.from('activity_log').insert({
      project_id: projectId,
      user_id: req.user!.id,
      action: 'member_role_updated',
      target_type: 'member',
      target_id: userId,
    });

    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const removeMember = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, userId } = req.params;
    assertValidUuid(userId, 'userId');

    const { data: existingTarget } = await supabase
      .from('project_members')
      .select('role')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (!existingTarget) {
      res.status(404).json({ error: { message: 'Member not found in this project' } });
      return;
    }

    if (!canManageTargetRole(req.userRole, existingTarget.role)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Only an admin can remove an admin member' } });
      return;
    }

    await checkLockoutGuardrail(projectId, { removedUserId: userId });

    // Get user's email so we can also revoke any pending invites
    const { data: userData } = await supabase
      .from('users')
      .select('email')
      .eq('id', userId)
      .single();

    const { error } = await supabase
      .from('project_members')
      .delete()
      .eq('project_id', projectId)
      .eq('user_id', userId);

    if (error) throw error;

    // Also revoke any pending invitations for this user so they cannot re-join
    // via an old invite link without a new explicit invitation from an admin
    if (userData?.email) {
      await supabase
        .from('invitations')
        .update({ status: 'revoked' })
        .eq('project_id', projectId)
        .ilike('email', userData.email)
        .eq('status', 'pending');
    }

    await supabase.from('activity_log').insert({
      project_id: projectId,
      user_id: req.user!.id,
      action: 'member_removed',
      target_type: 'member',
      target_id: userId,
    });

    res.json({ message: 'Member removed successfully' });
  } catch (error) {
    next(error);
  }
};
