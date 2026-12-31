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

  const requestKey = `${projectId}:${userId}:${memberRole}`;
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const loading = canManageOverrides && loadedKey !== requestKey;
  const [role, setRole] = useState<string>('');
  const [resolved, setResolved] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<{ permission_key: string, effect: string }[]>([]);
  const [catalog, setCatalog] = useState<string[]>([]);
  const [defaults, setDefaults] = useState<Record<string, string[]>>({});

  useEffect(() => {
    if (!canManageOverrides) return;
    let cancelled = false;
    Promise.all([
      fetchMemberPermissions(projectId, userId),
      fetchPermissionCatalog(projectId)
    ])
      .then(([perms, cat]) => {
        if (cancelled) return;
        setRole(perms.role);
        setResolved(perms.resolved);
        setOverrides(perms.overrides);
        setCatalog(cat.catalog);
        setDefaults(cat.defaults);
      })
      .catch((err) => {
        if (cancelled) return;
        console.error(err);
        toast.error('Failed to load permissions');
      })
      .finally(() => {
        if (!cancelled) setLoadedKey(requestKey);
      });
    return () => { cancelled = true; };
  }, [projectId, userId, canManageOverrides, requestKey]);

  const handleOverride = async (key: string, newEffect: 'grant' | 'revoke' | 'default') => {
    // ── Optimistic update: apply change to local state immediately ──
    const prevResolved = { ...resolved };
    const prevOverrides = [...overrides];

    // Compute new local override list
    const nextOverrides = newEffect === 'default'
      ? overrides.filter(o => o.permission_key !== key)
      : [
        ...overrides.filter(o => o.permission_key !== key),
        { permission_key: key, effect: newEffect }
      ];

    // Compute new resolved value
    const roleDefaults = defaults[role] || [];
    const isGrantedByRole = roleDefaults.includes(key);
    const nextResolved = {
      ...resolved,
      [key]: newEffect === 'default' ? isGrantedByRole : newEffect === 'grant'
    };

    setOverrides(nextOverrides);
    setResolved(nextResolved);

    // ── Background write ──
    try {
      if (newEffect === 'default') {
        await clearPermissionOverride(projectId, userId, key);
      } else {
        await setPermissionOverride(projectId, userId, key, newEffect);
      }
      toast.success('Permission updated');

      // If the user modified their own permissions, reload context
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id === userId) {
        refreshPermissions();
      }

      if (onUpdate) onUpdate();
    } catch (err: unknown) {
      // Revert on failure
      setOverrides(prevOverrides);
      setResolved(prevResolved);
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
      <div className="space-y-2 max-h-75 overflow-y-auto pr-1">
        {catalog.map(key => {
          const isDefaultGranted = roleDefaults.includes(key);
          const override = overrides.find(o => o.permission_key === key);
          const isResolvedGranted = resolved[key];
          const isMeta = key === 'permissions.manage_overrides';

          return (
            <div key={key} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-md bg-surface-sunken border border-border-subtle/70 text-xs">
              <div className="flex flex-col gap-0.5 min-w-0">
                <span className="font-mono text-foreground break-all">{key}</span>
                <span className="text-[10px] text-muted-foreground">
                  {isMeta ? 'Cannot be overridden' : (isDefaultGranted ? 'Granted by role' : 'Denied by role')}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isResolvedGranted ? (
                  <ShieldCheck className="h-4 w-4 text-accent-forest" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-error" />
                )}
                <select
                  aria-label={`Permission override for ${key}`}
                  disabled={isMeta}
                  value={override ? override.effect : 'default'}
                  onChange={e => handleOverride(key, e.target.value as 'grant' | 'revoke' | 'default')}
                  className="h-7 px-2 text-xs border border-border-subtle rounded-sm bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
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
