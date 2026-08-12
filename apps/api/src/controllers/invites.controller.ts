import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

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

export const createInvite = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { email, role } = req.body;
    const userId = req.user.id;

    if (!email || !role) {
      res.status(400).json({ error: { message: 'Email and role are required' } });
      return;
    }

    if (!['admin', 'project_lead', 'researcher', 'viewer'].includes(role)) {
      res.status(400).json({ error: { message: 'Invalid role' } });
      return;
    }

    // Check if user is already a member
    const { data: existingUsers, error: usersError } = await supabase
      .from('users')
      .select('id')
      .eq('email', email);

    if (usersError) throw usersError;

    if (existingUsers && existingUsers.length > 0) {
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', existingUsers[0].id)
        .maybeSingle();
        
      if (member) {
        res.status(409).json({ error: { message: 'User is already a member of this project' } });
        return;
      }
    }

    // Check for existing pending/accepted invite
    const { data: existingInvites, error: checkError } = await supabase
      .from('invitations')
      .select('*')
      .eq('project_id', projectId)
      .eq('email', email)
      .in('status', ['pending', 'accepted']);

    if (checkError) throw checkError;

    if (existingInvites && existingInvites.length > 0) {
      res.status(409).json({ error: { message: 'Invitation already exists or user is already a member' } });
      return;
    }

    // Trigger Supabase Auth native invite
    const { data: inviteData, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(email, {
      data: { project_id: projectId, role: role } // Metadata
    });

    if (inviteError) {
      // If error is that the user already exists (Auth-wise), we can proceed to insert the invite.
      // We only log if it's a different, unexpected error.
      if (!inviteError.message.includes('already been registered')) {
        console.warn('Supabase inviteUserByEmail returned error:', inviteError.message);
      }
    }

    const { data, error } = await supabase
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

    if (error) throw error;

    res.status(201).json(data);
  } catch (error) {
    next(error);
  }
};

export const revokeInvite = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, inviteId } = req.params;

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
