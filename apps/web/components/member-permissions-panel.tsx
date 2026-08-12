'use client';

import { useState, useEffect } from 'react';
import { fetchMemberPermissions, fetchPermissionCatalog, setPermissionOverride, clearPermissionOverride } from '@/lib/api';
import { toast } from 'sonner';
import { Shield, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useProject } from '@/contexts/ProjectContext';
import { supabase } from '@/lib/supabase-client';

interface MemberPermissionsPanelProps {
  projectId: string;
  userId: string;
  memberRole: string;
  onUpdate?: () => void;
}

export function MemberPermissionsPanel({ projectId, userId, memberRole, onUpdate }: MemberPermissionsPanelProps) {
  const { hasPermission, refreshPermissions } = useProject();
  const canManageOverrides = hasPermission('permissions.manage_overrides');
  
  const [loading, setLoading] = useState(canManageOverrides);
  const [role, setRole] = useState<string>('');
  const [resolved, setResolved] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<{ permission_key: string, effect: string }[]>([]);
  
  const [catalog, setCatalog] = useState<string[]>([]);
  const [defaults, setDefaults] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!canManageOverrides) {
      return;
    }

    let isMounted = true;
    Promise.all([
      fetchMemberPermissions(projectId, userId),
      fetchPermissionCatalog(projectId)
    ]).then(([perms, cat]) => {
      if (!isMounted) return;
      setRole(perms.role);
      setResolved(perms.resolved);
      setOverrides(perms.overrides);
      setCatalog(cat.catalog);
      setDefaults(cat.defaults);
      setLoading(false);
    }).catch(err => {
      console.error(err);
      if (isMounted) {
        toast.error('Failed to load permissions');
        setLoading(false);
      }
    });

    return () => { isMounted = false; };
  }, [projectId, userId, canManageOverrides, memberRole]);

  const handleOverride = async (key: string, newEffect: 'grant' | 'revoke' | 'default') => {
    try {
      if (newEffect === 'default') {
        await clearPermissionOverride(projectId, userId, key);
      } else {
        await setPermissionOverride(projectId, userId, key, newEffect);
      }
      toast.success('Permission updated');
      
      // Refresh local state
      const perms = await fetchMemberPermissions(projectId, userId);
      setRole(perms.role);
      setResolved(perms.resolved);
      setOverrides(perms.overrides);
      if (onUpdate) onUpdate();
      
      // If the user modified their own permissions, reload context
      if (userId === (await supabase.auth.getSession()).data.session?.user?.id) {
        refreshPermissions();
      }
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(error.response?.data?.error?.message || 'Failed to update permission');
    }
  };

  if (!canManageOverrides) return null;
  if (loading) return <div className="p-4 text-xs text-muted-foreground">Loading permissions...</div>;

  const roleDefaults = defaults[role] || [];

  return (
    <div className="mt-4 border-t border-border-subtle pt-4">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-2">
        <Shield className="h-3.5 w-3.5" />
        Permission Overrides
      </h4>
      <div className="space-y-2 max-h-75 overflow-y-auto pr-2 custom-scrollbar">
        {catalog.map(key => {
          const isDefaultGranted = roleDefaults.includes(key);
          const override = overrides.find(o => o.permission_key === key);
          const isResolvedGranted = resolved[key];
          const isMeta = key === 'permissions.manage_overrides';

          return (
            <div key={key} className="flex items-center justify-between p-2 rounded bg-surface-sunken border border-border-subtle/50 text-xs">
              <div className="flex flex-col gap-0.5">
                <span className="font-mono text-foreground">{key}</span>
                <span className="text-[10px] text-muted-foreground">
                  {isMeta ? 'Cannot be overridden' : (isDefaultGranted ? 'Granted by role' : 'Denied by role')}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isResolvedGranted ? (
                  <ShieldCheck className="h-4 w-4 text-accent-forest" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-error" />
                )}
                <select
                  disabled={isMeta}
                  value={override ? override.effect : 'default'}
                  onChange={e => handleOverride(key, e.target.value as 'grant' | 'revoke' | 'default')}
                  className="h-7 text-xs border border-border-subtle rounded bg-surface focus:outline-none disabled:opacity-50"
                >
                  <option value="default">Default</option>
                  <option value="grant">Force Grant</option>
                  <option value="revoke">Force Revoke</option>
                </select>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
