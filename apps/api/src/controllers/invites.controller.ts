import { logger } from '../utils/logger';
import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { assertValidUuid, canManageTargetRole, normalizeAndValidateEmail } from '../utils/security';

/**
 * GET /api/projects/:projectId/invites
 * List pending invitations for this project (admin view)
 */
export const getInvites = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;

    const { data, error } = await supabase
      .from('invitations')
      .select('*')
      .eq('project_id', projectId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) throw error;

    res.json(data);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/projects/:projectId/invites
 * Invite a user by email. 
 * Per Architecture.md §3.10:
 *   - New user (no account): inviteUserByEmail, create invitations row
 *   - Existing user: create invitations row, send magic-link OTP email
 *   - NEVER auto-insert into project_members — that only happens on explicit Accept
 */
export const createInvite = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { email: rawEmail, role } = req.body;
    const userId = req.user.id;

    const email = normalizeAndValidateEmail(rawEmail);
    if (!email || !role) {
      res.status(400).json({ error: { message: 'A valid email and role are required' } });
      return;
    }

    if (!['admin', 'project_lead', 'researcher', 'viewer'].includes(role)) {
      res.status(400).json({ error: { message: 'Invalid role' } });
      return;
    }

    if (!canManageTargetRole(req.userRole, role)) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'You cannot invite a member with a role higher than or equal to admin unless you are an admin' } });
      return;
    }

    // Check if user is already a member (case-insensitive email)
    const { data: existingUsers } = await supabase
      .from('users')
      .select('id')
      .ilike('email', email);

    if (existingUsers && existingUsers.length > 0) {
      const existingUserId = existingUsers[0].id;
      const { data: member } = await supabase
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('user_id', existingUserId)
        .maybeSingle();

      if (member) {
        res.status(409).json({ error: { message: 'User is already a member of this project' } });
        return;
      }
    }

    // Check for an existing pending invite for this email in this project
    const { data: existingInvites } = await supabase
      .from('invitations')
      .select('id')
      .eq('project_id', projectId)
      .ilike('email', email)
      .eq('status', 'pending');

    if (existingInvites && existingInvites.length > 0) {
      res.status(409).json({ error: { message: 'An invitation already exists for this email' } });
      return;
    }

    // Determine if this is a new user (no Supabase Auth account) or existing
    const isNewUser = !existingUsers || existingUsers.length === 0;

    // Create the invitation record first
    const { data: invitation, error: inviteInsertError } = await supabase
      .from('invitations')
      .insert({
        project_id: projectId,
        email,
        role,
        invited_by: userId,
        status: 'pending'
      })
      .select()
      .single();

    if (inviteInsertError) throw inviteInsertError;

    const acceptUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'}/invitations/accept?inviteId=${invitation.id}`;

    if (isNewUser) {
      // New user: Supabase will create the account and send signup email
      const { error: authInviteError } = await supabase.auth.admin.inviteUserByEmail(email, {
        redirectTo: acceptUrl,
        data: { invite_id: invitation.id, project_id: projectId, role }
      });

      if (authInviteError) {
        // If auth invite fails for an unexpected reason, clean up the invite row
        await supabase.from('invitations').delete().eq('id', invitation.id);
        throw authInviteError;
      }
    } else {
      // Existing user: send a magic-link sign-in email that redirects to Accept/Reject
      const { error: otpError } = await supabase.auth.signInWithOtp({
        email,
        options: {
          emailRedirectTo: acceptUrl,
          shouldCreateUser: false
        }
      });

      if (otpError) {
        // Non-fatal: invitation row is created, user can still find it in-app
        logger.warn(`[invites] signInWithOtp for existing user failed: ${otpError.message}`);
      }
    }

    // Log to activity_log
    await supabase.from('activity_log').insert({
      project_id: projectId,
      user_id: userId,
      action: 'invite_sent',
      target_type: 'invitation',
      target_id: invitation.id
    });

    res.status(201).json(invitation);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/projects/:projectId/invites/:inviteId/revoke
 * Revoke a pending invitation (admin/project_lead action)
 */
export const revokeInvite = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, inviteId } = req.params;
    assertValidUuid(inviteId, 'inviteId');

    const { data, error } = await supabase
      .from('invitations')
      .update({ status: 'revoked' })
      .eq('id', inviteId)
      .eq('project_id', projectId)
      .eq('status', 'pending')
      .select()
      .single();

    if (error) throw error;

    res.json(data);
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/invitations/pending
 * Returns all pending invitations for the currently logged-in user's email.
 * Used for the in-app invitation inbox.
 */
export const getMyPendingInvites = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const userEmail = (req.user.email || '').trim().toLowerCase();

    const { data, error } = await supabase
      .from('invitations')
      .select(`
        *,
        projects ( id, name )
      `)
      .ilike('email', userEmail)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) throw error;

    res.json(data);
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/invitations/:inviteId/accept
 * Accept an invitation — creates project_members row, marks invite accepted.
 * Per Architecture.md §3.10: ONLY this explicit action creates membership.
 */
export const acceptInvite = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { inviteId } = req.params;
    assertValidUuid(inviteId, 'inviteId');
    const userId = req.user.id;
    const userEmail = (req.user.email || '').trim().toLowerCase();

    // Ensure the accepting user exists in public.users (required for FK in project_members)
    await supabase.from('users').upsert({
      id: userId,
      email: userEmail,
      full_name: req.user.user_metadata?.full_name || '',
    });

    // Fetch the invitation
    const { data: invitation, error: fetchError } = await supabase
      .from('invitations')
      .select('*')
      .eq('id', inviteId)
      .ilike('email', userEmail)
      .eq('status', 'pending')
      .single();

    if (fetchError || !invitation) {
      res.status(404).json({ error: { message: 'Invitation not found or already actioned' } });
      return;
    }

    // Check if already a member (edge case: accepted a second invitation)
    const { data: existingMember } = await supabase
      .from('project_members')
      .select('id')
      .eq('project_id', invitation.project_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (existingMember) {
      // Already a member — just mark invite accepted and return success
      await supabase.from('invitations')
        .update({ status: 'accepted', accepted_at: new Date().toISOString() })
        .eq('id', inviteId);
      res.json({ message: 'Already a member', project_id: invitation.project_id });
      return;
    }

    // Create project_members row
    const { error: memberError } = await supabase
      .from('project_members')
      .insert({
        project_id: invitation.project_id,
        user_id: userId,
        role: invitation.role
      });

    if (memberError) throw memberError;

    // Mark invitation accepted
    await supabase
      .from('invitations')
      .update({ status: 'accepted', accepted_at: new Date().toISOString() })
      .eq('id', inviteId);

    // Log to activity_log
    await supabase.from('activity_log').insert({
      project_id: invitation.project_id,
      user_id: userId,
      action: 'invite_accepted',
      target_type: 'invitation',
      target_id: inviteId
    });

    res.json({ message: 'Invitation accepted', project_id: invitation.project_id, role: invitation.role });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/invitations/:inviteId/reject
 * Reject an invitation — sets status to 'rejected', creates NO project_members row.
 */
export const rejectInvite = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { inviteId } = req.params;
    assertValidUuid(inviteId, 'inviteId');
    const userEmail = (req.user.email || '').trim().toLowerCase();

    const { data, error } = await supabase
      .from('invitations')
      .update({ status: 'rejected' })
      .eq('id', inviteId)
      .ilike('email', userEmail)
      .eq('status', 'pending')
      .select()
      .single();

    if (error || !data) {
      res.status(404).json({ error: { message: 'Invitation not found or already actioned' } });
      return;
    }

    res.json({ message: 'Invitation rejected' });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/projects/:projectId/leave
 * Self-exit: any member can leave a project themselves.
 * Per Architecture.md §3.10: uses the SAME last-admin guardrail as removal.
 */
export const leaveProject = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const userId = req.user.id;

    // Fetch current membership
    const { data: membership, error: memberError } = await supabase
      .from('project_members')
      .select('role')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .single();

    if (memberError || !membership) {
      res.status(404).json({ error: { message: 'You are not a member of this project' } });
      return;
    }

    // Last-admin guardrail: check if removing this user would leave no admin
    if (membership.role === 'admin') {
      const { data: adminMembers } = await supabase
        .from('project_members')
        .select('user_id')
        .eq('project_id', projectId)
        .eq('role', 'admin');

      if (!adminMembers || adminMembers.length <= 1) {
        res.status(409).json({
          error: {
            code: 'LAST_ADMIN',
            message: 'You are the sole admin of this project. Transfer the admin role to another member before leaving.'
          }
        });
        return;
      }
    }

    // Remove from project_members
    const { error: deleteError } = await supabase
      .from('project_members')
      .delete()
      .eq('project_id', projectId)
      .eq('user_id', userId);

    if (deleteError) throw deleteError;

    // Revoke any pending invitations so they cannot re-join without a new invite
    const userRecord = await supabase.from('users').select('email').eq('id', userId).single();
    if (userRecord.data?.email) {
      await supabase
        .from('invitations')
        .update({ status: 'revoked' })
        .eq('project_id', projectId)
        .eq('email', userRecord.data.email)
        .eq('status', 'pending');
    }

    // Log to activity_log
    await supabase.from('activity_log').insert({
      project_id: projectId,
      user_id: userId,
      action: 'self_exit',
      target_type: 'member',
      target_id: userId
    });

    res.json({ message: 'You have left the project' });
  } catch (error) {
    next(error);
  }
};
