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
      const existingUserId = existingUsers[0].id;
      const { data: member, error: memberError } = await supabase
        .from('project_members')
        .select('*')
        .eq('project_id', projectId)
        .eq('user_id', existingUserId)
        .maybeSingle();
        
      if (member) {
        res.status(409).json({ error: { message: 'User is already a member of this project' } });
        return;
      }

      // User exists but is not a member. Add them directly.
      const { error: insertError } = await supabase
        .from('project_members')
        .insert({
          project_id: projectId,
          user_id: existingUserId,
          role: role
        });

      if (insertError) throw insertError;
      
      res.status(201).json({ message: 'User added directly to project', user_id: existingUserId, role });
      return;
    }

    // Check for existing pending/accepted invite (only needed if user does not exist)
    const { data: existingInvites, error: checkError } = await supabase
      .from('invitations')
      .select('*')
      .eq('project_id', projectId)
      .eq('email', email)
      .in('status', ['pending', 'accepted']);

    if (checkError) throw checkError;

    if (existingInvites && existingInvites.length > 0) {
      res.status(409).json({ error: { message: 'Invitation already exists for this email' } });
      return;
    }

    // User does not exist, trigger Supabase Auth native invite
    const { data: inviteData, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(email, {
      data: { project_id: projectId, role: role } // Metadata
    });

    if (inviteError) {
      console.warn('Supabase inviteUserByEmail returned error:', inviteError.message);
      // We will still create the invitation record so it can be handled later if needed,
      // but if invite fails entirely due to unexpected reasons, we might want to throw
      if (!inviteError.message.includes('already been registered')) {
        throw inviteError;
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
