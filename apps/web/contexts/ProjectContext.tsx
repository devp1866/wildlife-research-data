'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  fetchProjects,
  fetchProjectAnalytics,
  syncUser,
  fetchMemberPermissions,
  fetchMyPendingInvites,
} from '@/lib/api';
import { getCachedSession, getSyncSession } from '@/lib/supabase-client';
import { getQueryCache, setQueryCache } from '@/lib/query-cache';

export interface Project {
  id: string;
  name: string;
  description: string | null;
  timezone?: string;
  created_at: string;
  role?: string;
}

interface ProjectContextType {
  projects: Project[];
  activeProjectId: string | null;
  activeProject: Project | null;
  setActiveProjectId: (id: string | null) => void;
  loading: boolean;
  refreshProjects: () => Promise<void>;
  permissions: Record<string, boolean>;
  hasPermission: (key: string) => boolean;
  refreshPermissions: () => Promise<void>;
  pendingInvites: PendingInvite[];
  refreshPendingInvites: () => Promise<void>;
  processingCount: number; // live count of sightings currently being processed
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export interface PendingInvite {
  id: string;
  project_id: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
  projects?: { id: string; name: string };
}

function getProjectsCacheKey(): string | null {
  const userId = getSyncSession()?.user?.id;
  return userId ? `wildlife_projects_v1_${userId}` : null;
}

function readCachedProjects(): Project[] {
  if (typeof window === 'undefined') return [];
  try {
    const cacheKey = getProjectsCacheKey();
    if (!cacheKey) return [];
    const raw = localStorage.getItem(cacheKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const ProjectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [projects, setProjects] = useState<Project[]>(() => readCachedProjects());
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('wildlife_active_project_id');
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(() => readCachedProjects().length === 0);
  const [permissions, setPermissions] = useState<Record<string, boolean>>(() => {
    if (typeof window !== 'undefined') {
      const storedId = localStorage.getItem('wildlife_active_project_id');
      if (storedId) {
        try {
          const cached = localStorage.getItem(`wildlife_perms_${storedId}`);
          if (cached) return JSON.parse(cached);
        } catch {
          // Non-fatal
        }
      }
    }
    return {};
  });
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [processingCount, setProcessingCount] = useState(0);
  const [projectsVerified, setProjectsVerified] = useState(false);

  const loadPermissions = useCallback(async (projectId: string) => {
    try {
      const data = await fetchMemberPermissions(projectId, 'me');
      if (data?.resolved) {
        setPermissions(data.resolved);
        if (typeof window !== 'undefined') {
          localStorage.setItem(`wildlife_perms_${projectId}`, JSON.stringify(data.resolved));
        }
      }
    } catch (err: unknown) {
      const e = err as { response?: { status?: number; data?: { error?: { code?: string } } } };
      const status = e?.response?.status;
      const code = e?.response?.data?.error?.code;
      if (status === 403 || status === 404 || code === 'FORBIDDEN' || code === 'NOT_FOUND') {
        // Clear stale project selection & cached permissions when membership no longer exists
        setPermissions({});
        if (typeof window !== 'undefined') {
          try {
            localStorage.removeItem(`wildlife_perms_${projectId}`);
            if (localStorage.getItem('wildlife_active_project_id') === projectId) {
              localStorage.removeItem('wildlife_active_project_id');
            }
          } catch {
            // Non-fatal
          }
        }
        setActiveProjectId(current => (current === projectId ? null : current));
        return;
      }
      console.error('Failed to load permissions', err);
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      const session = await getCachedSession();
      const userId = session?.user?.id;

      // Sync user profile at most once per browser session in the background (non-blocking)
      if (userId && typeof window !== 'undefined') {
        const syncKey = `wildlife_synced_${userId}`;
        if (!sessionStorage.getItem(syncKey)) {
          syncUser()
            .then(() => {
              try { sessionStorage.setItem(syncKey, '1'); } catch { /* ignore */ }
            })
            .catch((e) => console.error('Failed to sync user profile', e));
        }
      }

      // Fetch projects & pending invites in parallel (eliminates sequential waterfall)
      const [projectsRes, invitesRes] = await Promise.allSettled([
        fetchProjects(),
        fetchMyPendingInvites(),
      ]);

      if (projectsRes.status === 'fulfilled') {
        const projectList = Array.isArray(projectsRes.value) ? projectsRes.value : [];
        setProjects(projectList);

        if (userId && typeof window !== 'undefined') {
          try {
            localStorage.setItem(`wildlife_projects_v1_${userId}`, JSON.stringify(projectList));
          } catch {
            // Non-fatal quota error
          }
        }

        // Auto-select: keep current if valid, else localStorage, else first
        setActiveProjectId(current => {
          const validCurrent = current && projectList.some(p => p.id === current) ? current : null;
          const stored = typeof window !== 'undefined' ? localStorage.getItem('wildlife_active_project_id') : null;
          const validStored = stored && projectList.some(p => p.id === stored) ? stored : null;
          const next = validCurrent ?? validStored ?? (projectList.length > 0 ? projectList[0].id : null);

          if (stored && !validStored && typeof window !== 'undefined') {
            try {
              localStorage.removeItem(`wildlife_perms_${stored}`);
              if (!next) localStorage.removeItem('wildlife_active_project_id');
            } catch {
              // Non-fatal
            }
          }
          return next;
        });
        setProjectsVerified(true);
      }

      if (invitesRes.status === 'fulfilled') {
        setPendingInvites(Array.isArray(invitesRes.value) ? invitesRes.value : []);
      } else {
        setPendingInvites([]);
      }
    } catch (err) {
      console.error('Failed to load projects', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!projectsVerified) return;
    if (activeProjectId && typeof window !== 'undefined') {
      localStorage.setItem('wildlife_active_project_id', activeProjectId);
      queueMicrotask(() => {
        loadPermissions(activeProjectId);
      });
    } else {
      queueMicrotask(() => setPermissions({}));
    }
  }, [activeProjectId, projectsVerified, loadPermissions]);

  useEffect(() => {
    let mounted = true;
    queueMicrotask(() => {
      if (mounted) {
        void loadProjects();
      }
    });
    return () => {
      mounted = false;
    };
  }, [loadProjects]);

  // ── Warm-prefetch Dashboard / Analytics cache & derive processingCount via API ──
  useEffect(() => {
    if (!projectsVerified || !activeProjectId) return;
    let active = true;
    const cacheKey = `analytics:${activeProjectId}:all:all`;

    const applyProcessingFromAnalytics = (data: { statusCounts?: { processing?: number; unprocessed?: number } } | undefined) => {
      if (!active || !data?.statusCounts) return;
      const count = (data.statusCounts.processing || 0) + (data.statusCounts.unprocessed || 0);
      setProcessingCount(count);
    };

    const cached = getQueryCache<{ statusCounts?: { processing?: number; unprocessed?: number } }>(cacheKey);
    if (cached) {
      queueMicrotask(() => applyProcessingFromAnalytics(cached));
    }

    fetchProjectAnalytics(activeProjectId)
      .then((data) => {
        if (!active) return;
        setQueryCache(cacheKey, data);
        applyProcessingFromAnalytics(data);
      })
      .catch(() => {
        // Non-fatal
      });

    return () => {
      active = false;
    };
  }, [activeProjectId, projectsVerified]);

  // Light background refresh ONLY when active ML jobs are in flight
  useEffect(() => {
    if (!activeProjectId || processingCount <= 0) return;
    let active = true;
    const timer = setInterval(() => {
      fetchProjectAnalytics(activeProjectId)
        .then((data) => {
          if (!active) return;
          setQueryCache(`analytics:${activeProjectId}:all:all`, data);
          const count = (data?.statusCounts?.processing || 0) + (data?.statusCounts?.unprocessed || 0);
          setProcessingCount(count);
        })
        .catch(() => {
          // Non-fatal
        });
    }, 10_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [activeProjectId, processingCount]);

  const activeProject = projects.find(p => p.id === activeProjectId) ?? null;

  const hasPermission = useCallback((key: string) => {
    if (key in permissions) {
      return permissions[key];
    }
    return false;
  }, [permissions]);

  const refreshPermissions = useCallback(async () => {
    if (activeProjectId) await loadPermissions(activeProjectId);
  }, [activeProjectId, loadPermissions]);

  const refreshPendingInvites = useCallback(async () => {
    try {
      const invites = await fetchMyPendingInvites();
      setPendingInvites(invites);
    } catch {
      // Non-fatal
    }
  }, []);

  return (
    <ProjectContext.Provider value={{
      projects,
      activeProjectId,
      activeProject,
      setActiveProjectId,
      loading,
      refreshProjects: loadProjects,
      permissions,
      hasPermission,
      refreshPermissions,
      pendingInvites,
      refreshPendingInvites,
      processingCount: activeProjectId ? processingCount : 0,
    }}>
      {children}
    </ProjectContext.Provider>
  );
};

export const useProject = () => {
  const context = useContext(ProjectContext);
  if (context === undefined) {
    throw new Error('useProject must be used within a ProjectProvider');
  }
  return context;
};
