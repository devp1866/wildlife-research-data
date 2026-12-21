import { logger } from '../utils/logger';
import { Response, NextFunction } from 'express';
import { supabase } from '../db/supabase';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { deleteProjectS3Folder } from '../services/storage.service';
import { isValidIanaTimezone } from '../utils/time';

export const createProject = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { name, description, timezone } = req.body;
    const userId = req.user.id;

    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120) {
      res.status(400).json({ error: { message: 'Project name is required (max 120 characters)' } });
      return;
    }

    const effectiveTimezone = timezone !== undefined ? String(timezone).trim() : 'UTC';
    if (!isValidIanaTimezone(effectiveTimezone)) {
      res.status(400).json({ error: { code: 'INVALID_TIMEZONE', message: 'Invalid IANA timezone identifier' } });
      return;
    }

    // Ensure the user exists in public.users to satisfy foreign key constraints
    const { error: userUpsertError } = await supabase
      .from('users')
      .upsert({ 
        id: userId, 
        email: req.user.email || '', 
        full_name: req.user.user_metadata?.full_name || '' 
      });
      
    if (userUpsertError) throw userUpsertError;

    // Resolve organization securely: ignore arbitrary client org_id unless the user
    // already holds an admin role on a project belonging to that org; otherwise use/create Default Org.
    let orgId: string | undefined;
    if (typeof req.body.org_id === 'string' && req.body.org_id.trim()) {
      const { data: userAdminProjects } = await supabase
        .from('project_members')
        .select('projects!inner(org_id)')
        .eq('user_id', userId)
        .eq('role', 'admin')
        .eq('projects.org_id', req.body.org_id.trim())
        .limit(1);
      if (userAdminProjects && userAdminProjects.length > 0) {
        orgId = req.body.org_id.trim();
      }
    }

    if (!orgId) {
      const { data: existingOrgs, error: findOrgError } = await supabase.from('organizations').select('id').limit(1);
      if (findOrgError) throw findOrgError;
      if (existingOrgs && existingOrgs.length > 0) {
        orgId = existingOrgs[0].id;
      } else {
        const { data: newOrg, error: createOrgError } = await supabase.from('organizations').insert({ name: 'Default Org' }).select().single();
        if (createOrgError) throw createOrgError;
        orgId = newOrg?.id;
      }
    }
    
    if (!orgId) {
      throw new Error('Failed to find or create an organization for the project');
    }

    // Insert into projects table
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .insert({
        org_id: orgId,
        name: name.trim(),
        description: typeof description === 'string' ? description.trim().slice(0, 1000) : null,
        timezone: effectiveTimezone,
      })
      .select()
      .single();

    if (projectError) throw projectError;

    // Insert into project_members table
    const { error: memberError } = await supabase
      .from('project_members')
      .insert({
        project_id: project.id,
        user_id: userId,
        role: 'admin',
      });

    if (memberError) throw memberError;

    res.status(201).json(project);
  } catch (error) {
    next(error);
  }
};

export const updateProject = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    const { name, empty_frame_policy, sensitive_species_overrides, timezone } = req.body;
    
    if (!name) {
      res.status(400).json({ error: { message: 'Project name is required' } });
      return;
    }

    const updatePayload: Record<string, unknown> = { name, empty_frame_policy };
    if (timezone !== undefined) {
      if (!isValidIanaTimezone(timezone)) {
        res.status(400).json({ error: { code: 'INVALID_TIMEZONE', message: 'Invalid IANA timezone identifier' } });
        return;
      }
      updatePayload.timezone = timezone.trim();
    }
    if (sensitive_species_overrides !== undefined) {
      const include = Array.isArray(sensitive_species_overrides?.include_species_ids)
        ? sensitive_species_overrides.include_species_ids.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      const exclude = Array.isArray(sensitive_species_overrides?.exclude_species_ids)
        ? sensitive_species_overrides.exclude_species_ids.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      updatePayload.sensitive_species_overrides = {
        include_species_ids: Array.from(new Set(include)),
        exclude_species_ids: Array.from(new Set(exclude)),
      };
    }

    const { data: project, error } = await supabase
      .from('projects')
      .update(updatePayload)
      .eq('id', projectId)
      .select()
      .single();

    if (error) throw error;

    res.json(project);
  } catch (error) {
    next(error);
  }
};

export const deleteProject = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;

    // 1. Purge all S3 storage objects under projects/${projectId}/ (images, thumbnails, docs)
    try {
      await deleteProjectS3Folder(projectId);
    } catch (s3Err) {
      logger.error({ err: s3Err }, `[deleteProject] Warning: S3 purge error for project ${projectId}:`);
    }

    // 2. Delete project via RPC that sets transaction-local app.allow_audit_purge='on'
    //    so append-only audit logs are purged strictly during authorized project deletion.
    const { error } = await supabase.rpc('delete_project_cascade_rpc', {
      p_project_id: projectId,
    });

    if (error) throw error;

    res.status(204).send();
  } catch (error) {
    next(error);
  }
};
