'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { fetchProjects, syncUser, fetchMemberPermissions, fetchMyPendingInvites } from '@/lib/api';
import { supabase } from '@/lib/supabase-client';

export interface Project {
  id: string;
  name: string;
  description: string | null;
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

export const ProjectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('wildlife_active_project_id');
    }
    return null;
  });
  const [loading, setLoading] = useState(true);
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

  const loadPermissions = useCallback(async (projectId: string) => {
    try {
      const data = await fetchMemberPermissions(projectId, 'me');
      if (data?.resolved) {
        setPermissions(data.resolved);
        if (typeof window !== 'undefined') {
          localStorage.setItem(`wildlife_perms_${projectId}`, JSON.stringify(data.resolved));
        }
      }
    } catch (err) {
      console.error('Failed to load permissions', err);
    }
  }, []);

  const loadProjects = useCallback(async () => {
    try {
      try {
        await syncUser();
      } catch (e) {
        console.error('Failed to sync user invitations', e);
      }
      
      const res = await fetchProjects();
      const projectList = Array.isArray(res) ? res : [];
      setProjects(projectList);
      
      // Auto-select: keep current if it's still valid, else use localStorage, else first
      setActiveProjectId(current => {
        if (current && projectList.some(p => p.id === current)) return current;
        const stored = typeof window !== 'undefined' ? localStorage.getItem('wildlife_active_project_id') : null;
        if (stored && projectList.some(p => p.id === stored)) return stored;
        if (projectList.length > 0) return projectList[0].id;
        return null;
      });

      // Check for pending invitations on every login
      try {
        const invites = await fetchMyPendingInvites();
        setPendingInvites(invites);
      } catch {
        // Non-fatal — don't block project loading if invite check fails
        setPendingInvites([]);
      }
    } catch (err) {
      console.error('Failed to load projects', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeProjectId && typeof window !== 'undefined') {
      localStorage.setItem('wildlife_active_project_id', activeProjectId);
      queueMicrotask(() => {
        loadPermissions(activeProjectId);
      });
    } else {
      queueMicrotask(() => setPermissions({}));
    }
  }, [activeProjectId, loadPermissions]);

  useEffect(() => {
    let mounted = true;
    const init = async () => {
      if (mounted) {
        await loadProjects();
      }
    };
    init();
    return () => {
      mounted = false;
    };
  }, [loadProjects]);

  // ── Live processing count via Supabase realtime ────────────────────────────
  useEffect(() => {
    if (!activeProjectId) return;

    // Initial fetch
    supabase
      .from('sightings')
      .select('id', { count: 'exact', head: true })
      .eq('project_id', activeProjectId)
      .in('status', ['processing', 'unprocessed'])
      .then(({ count }) => setProcessingCount(count ?? 0));

    // Realtime subscription
    const channel = supabase
      .channel(`processing-${activeProjectId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'sightings',
        filter: `project_id=eq.${activeProjectId}`,
      }, async () => {
        // Re-fetch count on any sightings change
        const { count } = await supabase
          .from('sightings')
          .select('id', { count: 'exact', head: true })
          .eq('project_id', activeProjectId)
          .in('status', ['processing', 'unprocessed']);
        setProcessingCount(count ?? 0);
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [activeProjectId]);

  const activeProject = projects.find(p => p.id === activeProjectId) ?? null;

  const hasPermission = useCallback((key: string) => {
    // If we have an explicit resolution, use it
    if (key in permissions) {
      return permissions[key];
    }
    // Fallback or deny if not loaded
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
