'use client';

import { useEffect, useState, useCallback } from 'react';
import { useProject } from '@/contexts/ProjectContext';
import { api } from '@/lib/api';
import { toast } from 'sonner';
import {
  FolderOpen, LogOut, Users, Crown, Eye, FlaskConical, Loader2, Plus,
  ShieldCheck
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { useRouter } from 'next/navigation';
import { createProject } from '@/lib/api';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface ProjectWithMeta {
  id: string;
  name: string;
  description: string | null;
  role: string;
  memberCount: number;
  created_at: string;
}

const ROLE_META: Record<string, { label: string; icon: React.ElementType; color: string }> = {
  admin: { label: 'Admin', icon: Crown, color: 'text-accent-amber-text' },
  project_lead: { label: 'Project Lead', icon: ShieldCheck, color: 'text-accent-sky' },
  researcher: { label: 'Researcher', icon: FlaskConical, color: 'text-accent-forest' },
  viewer: { label: 'Viewer', icon: Eye, color: 'text-muted-foreground' },
};

export default function MyProjectsPage() {
  const { projects, refreshProjects, setActiveProjectId } = useProject();
  const router = useRouter();

  const [projectsWithMeta, setProjectsWithMeta] = useState<ProjectWithMeta[]>([]);
  const [loading, setLoading] = useState(true);
  const [leaveTarget, setLeaveTarget] = useState<ProjectWithMeta | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectDesc, setNewProjectDesc] = useState('');
  const [creating, setCreating] = useState(false);

  const loadMeta = useCallback(async () => {
    if (projects.length === 0) {
      setProjectsWithMeta([]);
      setLoading(false);
      return;
    }
    try {
      // Fetch member counts in parallel
      const withCounts = await Promise.all(
        projects.map(async (p) => {
          try {
            const res = await api.get(`/projects/${p.id}/members`);
            return {
              ...p,
              description: (p as { description?: string | null }).description || null,
              created_at: (p as { created_at?: string }).created_at || '',
              memberCount: Array.isArray(res.data) ? res.data.length : 0,
            } as ProjectWithMeta;
          } catch {
            return { ...p, description: null, created_at: '', memberCount: 0 } as ProjectWithMeta;
          }
        })
      );
      setProjectsWithMeta(withCounts);
    } finally {
      setLoading(false);
    }
  }, [projects]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadMeta();
    });
    return () => {
      cancelled = true;
    };
  }, [loadMeta]);

  const handleLeave = async () => {
    if (!leaveTarget) return;
    setLeaving(true);
    try {
      await api.post(`/projects/${leaveTarget.id}/leave`);
      toast.success(`You have left "${leaveTarget.name}"`);
      await refreshProjects();
      setLeaveTarget(null);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(e.response?.data?.error?.message || 'Failed to leave project');
    } finally {
      setLeaving(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    setCreating(true);
    try {
      const res = await createProject({ name: newProjectName.trim(), description: newProjectDesc.trim() || undefined });
      await refreshProjects();
      setActiveProjectId(res.id);
      setIsCreateOpen(false);
      setNewProjectName('');
      setNewProjectDesc('');
      toast.success(`Project "${res.name}" created`);
      router.push('/dashboard');
    } catch {
      toast.error('Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight flex items-center gap-2">
            <FolderOpen className="h-5 w-5 text-accent-forest" /> My Projects
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            All projects you are a member of. You can leave any project at any time.
          </p>
        </div>
        <Button
          onClick={() => setIsCreateOpen(true)}
          className="bg-accent-forest hover:bg-canopy-mid text-white shrink-0"
        >
          <Plus className="h-4 w-4 mr-2" /> New Project
        </Button>
      </div>

      {/* Projects list */}
      {projectsWithMeta.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 px-4 text-center bg-surface bg-topo-pattern border border-dashed border-border-subtle rounded-md">
          <FolderOpen className="h-11 w-11 text-muted-foreground/40 mb-4" />
          <p className="text-sm font-medium text-foreground">You are not a member of any projects yet</p>
          <p className="text-xs text-muted-foreground mt-1">
            Create a project or accept an invitation to get started.
          </p>
          <Button
            className="mt-5 bg-accent-forest hover:bg-canopy-mid text-white"
            onClick={() => setIsCreateOpen(true)}
          >
            <Plus className="h-4 w-4 mr-2" /> Create Project
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {projectsWithMeta.map(project => {
            const roleMeta = ROLE_META[project.role] || ROLE_META.viewer;
            const RoleIcon = roleMeta.icon;
            const isAdmin = project.role === 'admin';

            return (
              <div
                key={project.id}
                className="bg-surface border border-border-subtle rounded-md p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4"
              >
                {/* Project icon */}
                <div className="h-11 w-11 rounded-md bg-accent-forest/10 border border-accent-forest/20 flex items-center justify-center text-accent-forest font-heading font-bold text-lg shrink-0">
                  {project.name.charAt(0).toUpperCase()}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-foreground truncate">
                      {project.name}
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-[10px] px-1.5 py-0 h-5 border-border-subtle flex items-center gap-1 ${roleMeta.color}`}
                    >
                      <RoleIcon className="h-3 w-3" />
                      {roleMeta.label}
                    </Badge>
                  </div>
                  {project.description && (
                    <p className="text-xs text-muted-foreground mt-0.5 truncate">{project.description}</p>
                  )}
                  <div className="flex items-center gap-3 mt-1.5">
                    <span className="text-xs text-muted-foreground flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      {project.memberCount} member{project.memberCount !== 1 ? 's' : ''}
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 text-xs border-border-subtle"
                    onClick={() => {
                      setActiveProjectId(project.id);
                      router.push('/dashboard');
                    }}
                  >
                    Open
                  </Button>
                  {!isAdmin && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-xs text-error hover:text-error hover:bg-error/10 gap-1"
                      onClick={() => setLeaveTarget(project)}
                    >
                      <LogOut className="h-3.5 w-3.5" /> Leave
                    </Button>
                  )}
                  {isAdmin && (
                    <span className="text-[10px] text-muted-foreground px-2" title="Admins cannot leave. Transfer your role first.">
                      Owner
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Leave Confirmation Dialog */}
      <Dialog open={!!leaveTarget} onOpenChange={(open) => !open && setLeaveTarget(null)}>
        <DialogContent className="sm:max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <DialogTitle className="font-heading text-error">Leave Project?</DialogTitle>
          </DialogHeader>
          <div className="py-3">
            <p className="text-sm text-muted-foreground">
              Are you sure you want to leave <strong className="text-foreground">{leaveTarget?.name}</strong>?
              You will lose access immediately and will need a new invitation to rejoin.
            </p>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setLeaveTarget(null)}
              className="border-border-subtle"
              disabled={leaving}
            >
              Cancel
            </Button>
            <Button
              onClick={handleLeave}
              disabled={leaving}
              className="bg-error hover:bg-error/90 text-white"
            >
              {leaving ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Leaving…</> : 'Yes, Leave Project'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create Project Dialog */}
      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent className="sm:max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <DialogTitle className="font-heading">Create New Project</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreate}>
            <div className="space-y-4 py-3">
              <div className="space-y-2">
                <Label htmlFor="newName">Project Name <span className="text-error">*</span></Label>
                <Input
                  id="newName"
                  placeholder="e.g. Serengeti Camera Traps"
                  value={newProjectName}
                  onChange={e => setNewProjectName(e.target.value)}
                  autoFocus
                  className="bg-surface-sunken border-border-subtle"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="newDesc">Description <span className="text-muted-foreground text-xs">(optional)</span></Label>
                <Input
                  id="newDesc"
                  placeholder="Brief description of this project"
                  value={newProjectDesc}
                  onChange={e => setNewProjectDesc(e.target.value)}
                  className="bg-surface-sunken border-border-subtle"
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={!newProjectName.trim() || creating}
                className="bg-accent-forest hover:bg-accent-forest/90 text-white"
              >
                {creating ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Creating…</> : 'Create Project'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
