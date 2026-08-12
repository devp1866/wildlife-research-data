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
  'permissions.manage_overrides'
] as const;

export type PermissionKey = typeof PERMISSION_CATALOG[number];

export const ROLE_DEFAULTS: Record<string, PermissionKey[]> = {
  viewer: [],
  researcher: [
    'sightings.upload',
    'sightings.download',
    'documents.upload',
    'documents.download'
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
    'members.invite'
  ],
  admin: [...PERMISSION_CATALOG]
};

export const resolvePermission = async (userId: string, projectId: string, key: string): Promise<boolean> => {
  // 1. Get role from project_members
  const { data: member, error: memberError } = await supabase
    .from('project_members')
    .select('role')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .single();

  if (memberError || !member || !member.role) {
    return false; // Not a member
  }

  const role = member.role;

  // 2. Exception: permissions.manage_overrides is strictly admin-only.
  // Overrides are ignored for this key.
  if (key === 'permissions.manage_overrides') {
    return role === 'admin';
  }

  // 3. Check for permission overrides
  const { data: override, error: overrideError } = await supabase
    .from('permission_overrides')
    .select('effect')
    .eq('project_id', projectId)
    .eq('user_id', userId)
    .eq('permission_key', key)
    .maybeSingle();

  if (override && !overrideError) {
    return override.effect === 'grant';
  }

  // 4. Fallback to role defaults
  const defaults = ROLE_DEFAULTS[role] || [];
  return defaults.includes(key as PermissionKey);
};
