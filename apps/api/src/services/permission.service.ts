import { supabase } from '../db/supabase';

export const PERMISSION_CATALOG = [
  'sightings.upload',
  'sightings.download',
  'sightings.delete',
  'sightings.verify',
  'map.edit_location',
  'folders.manage',
  'tags.manage',
  'cameras.manage',
  'documents.upload',
  'documents.download',
  'documents.delete',
  'project.edit_settings',
  'project.delete',
  'members.invite',
  'members.remove',
  'members.change_role',
  'permissions.manage_overrides',
  'view_precise_location'
] as const;

export type PermissionKey = typeof PERMISSION_CATALOG[number];

export const ROLE_DEFAULTS: Record<string, PermissionKey[]> = {
  viewer: [],
  researcher: [
    'sightings.upload',
    'sightings.download',
    'documents.upload',
    'documents.download',
    'view_precise_location'
  ],
  project_lead: [
    'sightings.upload',
    'sightings.download',
    'documents.upload',
    'documents.download',
    'sightings.delete',
    'sightings.verify',
    'map.edit_location',
    'folders.manage',
    'tags.manage',
    'cameras.manage',
    'documents.delete',
    'members.invite',
    'view_precise_location'
  ],
  admin: [...PERMISSION_CATALOG]
};

/**
 * Resolve a single permission key for a user.
 * Uses pre-fetched role + overrides map to avoid extra DB roundtrips.
 */
export const resolvePermissionFast = (
  role: string,
  overridesMap: Record<string, string>,
  key: string
): boolean => {
  if (key === 'permissions.manage_overrides') {
    return role === 'admin';
  }
  if (key in overridesMap) {
    return overridesMap[key] === 'grant';
  }
  const defaults = ROLE_DEFAULTS[role] || [];
  return defaults.includes(key as PermissionKey);
};

/**
 * Resolve all permissions for a user in 2 DB queries total (role + all overrides).
 * Replaces the old per-key resolvePermission which made 2 × N queries.
 */
export const resolveAllPermissions = async (
  userId: string,
  projectId: string
): Promise<{ role: string; resolved: Record<string, boolean>; overridesMap: Record<string, string> } | null> => {
  const [memberRes, overridesRes] = await Promise.all([
    supabase.from('project_members').select('role').eq('project_id', projectId).eq('user_id', userId).single(),
    supabase.from('permission_overrides').select('permission_key, effect').eq('project_id', projectId).eq('user_id', userId),
  ]);

  if (memberRes.error || !memberRes.data?.role) return null;

  const role = memberRes.data.role;
  const overridesMap: Record<string, string> = {};
  for (const o of overridesRes.data || []) {
    overridesMap[o.permission_key] = o.effect;
  }

  const resolved: Record<string, boolean> = {};
  for (const key of PERMISSION_CATALOG) {
    resolved[key] = resolvePermissionFast(role, overridesMap, key);
  }

  return { role, resolved, overridesMap };
};

/**
 * Legacy single-key resolver kept for compatibility with any direct callers.
 * Uses the batched path internally to stay efficient.
 */
export const resolvePermission = async (userId: string, projectId: string, key: string): Promise<boolean> => {
  const result = await resolveAllPermissions(userId, projectId);
  if (!result) return false;
  return resolvePermissionFast(result.role, result.overridesMap, key);
};
