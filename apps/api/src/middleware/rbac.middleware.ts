import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from './auth.middleware';
import { APIError } from './error.middleware';
import { supabase } from '../db/supabase';
import { assertValidUuid } from '../utils/security';
import { resolveAllPermissions, resolvePermissionFast, PermissionKey } from '../services/permission.service';

// Helper to determine the project ID for the current request
// It looks for projectId in req.params, then req.body, then req.query
const extractProjectId = (req: AuthenticatedRequest): string | null => {
  if (req.params.projectId) return req.params.projectId;
  if (req.body && req.body.projectId) return req.body.projectId;
  if (req.query && req.query.projectId) return req.query.projectId as string;
  return null;
};

export const requireMembership = (options?: { minRole?: string }) => {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user || !req.user.id) throw new APIError('User not authenticated', 'UNAUTHORIZED', 401);

      const rawProjectId = extractProjectId(req);
      if (!rawProjectId) throw new APIError('Project ID is required to authorize this request', 'MISSING_PROJECT_ID', 400);
      const projectId = assertValidUuid(rawProjectId, 'projectId');

      const { data, error } = await supabase
        .from('project_members')
        .select('role')
        .eq('project_id', projectId)
        .eq('user_id', req.user.id)
        .single();

      if (error || !data) throw new APIError('You do not have access to this project', 'FORBIDDEN', 403);

      req.userRole = data.role;

      if (options?.minRole) {
        const roles = ['viewer', 'researcher', 'project_lead', 'admin'];
        const userRoleIdx = roles.indexOf(data.role);
        const minRoleIdx = roles.indexOf(options.minRole);
        if (userRoleIdx < minRoleIdx) {
          throw new APIError('You do not have the required role for this action', 'INSUFFICIENT_PERMISSIONS', 403);
        }
      }

      next();
    } catch (err) {
      next(err);
    }
  };
};

export const requirePermission = (key: PermissionKey) => {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      if (!req.user || !req.user.id) throw new APIError('User not authenticated', 'UNAUTHORIZED', 401);

      const rawProjectId = extractProjectId(req);
      if (!rawProjectId) throw new APIError('Project ID is required to authorize this request', 'MISSING_PROJECT_ID', 400);
      const projectId = assertValidUuid(rawProjectId, 'projectId');

      const permData = await resolveAllPermissions(req.user.id, projectId);
      if (!permData) {
        throw new APIError('You do not have access to this project', 'FORBIDDEN', 403);
      }
      req.userRole = permData.role;

      const hasPerm = resolvePermissionFast(permData.role, permData.overridesMap, key);
      if (!hasPerm) {
        throw new APIError(`Missing required permission: ${key}`, 'INSUFFICIENT_PERMISSIONS', 403);
      }

      next();
    } catch (err) {
      next(err);
    }
  };
};
