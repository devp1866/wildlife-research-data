import { logger } from '../utils/logger';
import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../middleware/auth.middleware';
import { supabase } from '../db/supabase';
import { APIError } from '../middleware/error.middleware';
import { PERMISSION_CATALOG, ROLE_DEFAULTS, resolveAllPermissions, PermissionKey } from '../services/permission.service';
import { assertValidUuid } from '../utils/security';

export const getMemberPermissions = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId } = req.params;
    let { userId } = req.params;

    if (userId === 'me') {
      userId = req.user!.id;
    } else {
      assertValidUuid(userId, 'userId');
    }

    // Any member can inspect their own permissions; viewing another member's permissions
    // requires admin/override-management privileges.
    if (userId !== req.user!.id) {
      const callerPerms = await resolveAllPermissions(req.user!.id, projectId);
      const canInspectOthers =
        callerPerms?.role === 'admin' ||
        callerPerms?.resolved['permissions.manage_overrides'] ||
        callerPerms?.resolved['members.change_role'];
      if (!canInspectOthers) {
        throw new APIError('Insufficient permissions to inspect another member', 'FORBIDDEN', 403);
      }
    }

    // Single batched call: 2 DB queries total instead of 2 × N (N = 17 permission keys)
    const result = await resolveAllPermissions(userId, projectId);
    if (!result) {
      return res.status(404).json({ error: { message: 'Member not found in project' } });
    }

    res.json({
      role: result.role,
      resolved: result.resolved,
      overrides: Object.entries(result.overridesMap).map(([permission_key, effect]) => ({ permission_key, effect })),
    });
  } catch (err) {
    next(err);
  }
};

export const getPermissionCatalog = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    res.json({
      catalog: PERMISSION_CATALOG,
      defaults: ROLE_DEFAULTS
    });
  } catch (err) {
    next(err);
  }
};

export const checkLockoutGuardrail = async (projectId: string, simulatedChanges?: { removedUserId?: string, roleChanges?: Record<string, string> }) => {
  // Fetch all members AND all their overrides for this project in 2 queries (not N+1)
  const [membersRes, overridesRes] = await Promise.all([
    supabase.from('project_members').select('user_id, role').eq('project_id', projectId),
    supabase.from('permission_overrides')
      .select('user_id, permission_key, effect')
      .eq('project_id', projectId)
      .eq('permission_key', 'members.change_role'),
  ]);

  if (membersRes.error || !membersRes.data) throw new APIError('Failed to fetch members for guardrail check', 'INTERNAL_ERROR', 500);

  // Build override lookup: userId → effect
  const overrideByUser: Record<string, string> = {};
  for (const o of overridesRes.data || []) {
    overrideByUser[o.user_id] = o.effect;
  }

  let hasAdmin = false;
  let hasRoleChanger = false;

  for (const m of membersRes.data) {
    if (simulatedChanges?.removedUserId === m.user_id) continue;

    let simulatedRole = m.role;
    if (simulatedChanges?.roleChanges?.[m.user_id]) {
      simulatedRole = simulatedChanges.roleChanges[m.user_id];
    }

    if (simulatedRole === 'admin') hasAdmin = true;

    // Resolve members.change_role using in-memory data only — no extra DB queries
    const override = overrideByUser[m.user_id];
    let canChangeRole: boolean;
    if (override !== undefined) {
      canChangeRole = override === 'grant';
    } else {
      const defaults = ROLE_DEFAULTS[simulatedRole] || [];
      canChangeRole = defaults.includes('members.change_role' as PermissionKey);
    }

    if (canChangeRole) hasRoleChanger = true;
  }

  if (!hasAdmin && !hasRoleChanger) {
    throw new APIError('Action blocked: This would leave the project with no one able to manage roles or permissions.', 'LOCKOUT_PREVENTION', 400);
  }
};

const logActivity = async (projectId: string, userId: string, action: string, targetType: string, targetId: string) => {
  // Fire and forget
  supabase.from('activity_log').insert({
    project_id: projectId,
    user_id: userId,
    action,
    target_type: targetType,
    target_id: targetId
  }).then(({ error }) => {
    if (error) logger.error({ err: error }, 'Failed to write activity log:');
  });
};

export const setPermissionOverride = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, userId, permissionKey } = req.params;
    assertValidUuid(userId, 'userId');
    const { effect } = req.body;

    if (!['grant', 'revoke'].includes(effect)) {
      throw new APIError('Effect must be grant or revoke', 'VALIDATION_ERROR', 400);
    }

    if (!PERMISSION_CATALOG.includes(permissionKey as PermissionKey)) {
      throw new APIError('Invalid permission key', 'VALIDATION_ERROR', 400);
    }

    // Attempt the override upsert
    const { error } = await supabase.from('permission_overrides').upsert({
      project_id: projectId,
      user_id: userId,
      permission_key: permissionKey,
      effect,
      granted_by: req.user!.id
    }, {
      onConflict: 'project_id,user_id,permission_key'
    });

    if (error) throw new APIError('Failed to set permission override', 'DB_ERROR', 500);

    // Guardrail check
    try {
      await checkLockoutGuardrail(projectId);
    } catch (err) {
      // Rollback
      await supabase.from('permission_overrides').delete().eq('project_id', projectId).eq('user_id', userId).eq('permission_key', permissionKey);
      throw err;
    }

    logActivity(projectId, req.user!.id, 'set_override', 'user', userId);

    res.json({ message: 'Override set successfully' });
  } catch (err) {
    next(err);
  }
};

export const clearPermissionOverride = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  try {
    const { projectId, userId, permissionKey } = req.params;
    assertValidUuid(userId, 'userId');

    // Run lockout guardrail check BEFORE mutating when clearing a role-change grant
    if (permissionKey === 'members.change_role') {
      const [membersRes, overridesRes] = await Promise.all([
        supabase.from('project_members').select('user_id, role').eq('project_id', projectId),
        supabase.from('permission_overrides').select('user_id, effect').eq('project_id', projectId).eq('permission_key', 'members.change_role'),
      ]);
      const overrideMap: Record<string, string> = {};
      for (const o of overridesRes.data || []) {
        if (o.user_id !== userId) overrideMap[o.user_id] = o.effect;
      }
      const wouldHaveManager = (membersRes.data || []).some(m => {
        if (m.role === 'admin') return true;
        if (m.user_id in overrideMap) return overrideMap[m.user_id] === 'grant';
        return (ROLE_DEFAULTS[m.role] || []).includes('members.change_role');
      });
      if (!wouldHaveManager) {
        throw new APIError('Action blocked: This would leave the project with no one able to manage roles or permissions.', 'LOCKOUT_PREVENTION', 400);
      }
    }

    const { error } = await supabase.from('permission_overrides').delete()
      .eq('project_id', projectId)
      .eq('user_id', userId)
      .eq('permission_key', permissionKey);

    if (error) throw new APIError('Failed to clear permission override', 'DB_ERROR', 500);

    logActivity(projectId, req.user!.id, 'clear_override', 'user', userId);

    res.json({ message: 'Override cleared successfully' });
  } catch (err) {
    next(err);
  }
};
