'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { fetchProjects } from '@/lib/api';

export interface Project {
  id: string;
  name: string;
  description: string | null;
  created_at: string;
}

interface ProjectContextType {
  projects: Project[];
  activeProjectId: string | null;
  activeProject: Project | null;
  setActiveProjectId: (id: string | null) => void;
  loading: boolean;
  refreshProjects: () => Promise<void>;
}

const ProjectContext = createContext<ProjectContextType | undefined>(undefined);

export const ProjectProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [projects, setProjects] = useState<Project[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadProjects = useCallback(async () => {
    try {
      const res = await fetchProjects();
      const projectList = Array.isArray(res) ? res : [];
      setProjects(projectList);
      
      // Auto-select the first project if nothing is selected
      setActiveProjectId(current => {
        if (!current && projectList.length > 0) return projectList[0].id;
        return current;
      });
    } catch (err) {
      console.error('Failed to load projects', err);
    } finally {
      setLoading(false);
    }
  }, []);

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

  const activeProject = projects.find(p => p.id === activeProjectId) ?? null;

  return (
    <ProjectContext.Provider value={{ projects, activeProjectId, activeProject, setActiveProjectId, loading, refreshProjects: loadProjects }}>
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
