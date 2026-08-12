import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';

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
    const { role } = req.body;

    if (!['admin', 'project_lead', 'researcher', 'viewer'].includes(role)) {
      res.status(400).json({ error: { message: 'Invalid role' } });
      return;
    }

    // Check if trying to change the last admin
    if (role !== 'admin') {
      const { data: admins, error: countError } = await supabase
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('role', 'admin');
        
      if (countError) throw countError;
      
      if (admins.length <= 1) {
        // Is this user the only admin?
        const { data: thisMember } = await supabase
          .from('project_members')
          .select('role')
          .eq('project_id', projectId)
          .eq('user_id', userId)
          .maybeSingle();
          
        if (thisMember?.role === 'admin') {
          res.status(400).json({ error: { message: 'Cannot change role of the last admin' } });
          return;
        }
      }
    }

    const { data, error } = await supabase
      .from('project_members')
      .update({ role, updated_at: new Date().toISOString() })
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .select()
      .single();

    if (error) throw error;

    res.json(data);
  } catch (error) {
    next(error);
  }
};

export const removeMember = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, userId } = req.params;

    // Check if trying to remove the last admin
    const { data: thisMember } = await supabase
      .from('project_members')
      .select('role')
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .maybeSingle();

    if (thisMember?.role === 'admin') {
      const { data: admins, error: countError } = await supabase
        .from('project_members')
        .select('id')
        .eq('project_id', projectId)
        .eq('role', 'admin');
        
      if (countError) throw countError;
      
      if (admins.length <= 1) {
        res.status(400).json({ error: { message: 'Cannot remove the last admin' } });
        return;
      }
    }

    const { error } = await supabase
      .from('project_members')
      .delete()
      .eq('project_id', projectId)
      .eq('user_id', userId);

    if (error) throw error;

    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
