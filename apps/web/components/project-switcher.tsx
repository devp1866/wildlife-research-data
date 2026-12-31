'use client';

import { useProject } from '@/contexts/ProjectContext';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuGroup,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Check, ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createProject } from '@/lib/api';
import { toast } from 'sonner';

export default function ProjectSwitcher({
  collapsed = false,
  isMobile = false,
}: {
  collapsed?: boolean;
  isMobile?: boolean;
}) {
  const { projects, activeProjectId, setActiveProjectId, refreshProjects } = useProject();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [creating, setCreating] = useState(false);

  const activeProject = projects.find((p) => p.id === activeProjectId);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) return;
    setCreating(true);
    try {
      const res = await createProject({ name: newProjectName.trim(), description: '' });
      await refreshProjects();
      setActiveProjectId(res.id);
      setIsCreateOpen(false);
      setNewProjectName('');
      toast.success(`Project "${res.name}" created`);
    } catch {
      toast.error('Failed to create project. Please try again.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          className={`w-full flex items-center h-10 text-white/85 hover:text-white hover:bg-white/10 rounded-md transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark group overflow-hidden ${
            collapsed ? 'justify-center px-0' : 'justify-between px-2'
          }`}
          title={activeProject ? activeProject.name : 'Select Project'}
          aria-label={activeProject ? `Active project: ${activeProject.name}. Switch project` : 'Select project'}
        >
          <div className={`flex items-center gap-2.5 overflow-hidden ${collapsed ? '' : 'flex-1 min-w-0'}`}>
            <div className="h-7 w-7 rounded-sm bg-canopy-mid text-white flex items-center justify-center font-heading font-bold text-xs shrink-0 border border-white/15">
              {activeProject ? activeProject.name.charAt(0).toUpperCase() : '?'}
            </div>
            {!collapsed && (
              <span className="text-sm font-medium truncate flex-1 text-left whitespace-nowrap">
                {activeProject ? activeProject.name : 'Select Project'}
              </span>
            )}
          </div>
          {!collapsed && (
            <ChevronDown className="h-4 w-4 text-white/60 group-hover:text-white transition-colors shrink-0 ml-1" />
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          side={isMobile ? 'bottom' : collapsed ? 'right' : 'bottom'}
          sideOffset={8}
          className="w-56"
        >
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs text-muted-foreground">Projects</DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {projects.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-muted-foreground">
              No projects yet. Create your first project below.
            </div>
          ) : (
            projects.map((project) => {
              const isSelected = activeProjectId === project.id;
              return (
                <DropdownMenuItem
                  key={project.id}
                  onClick={() => setActiveProjectId(project.id)}
                  className={`flex items-center justify-between gap-2 ${
                    isSelected ? 'bg-accent-forest/10 text-accent-forest font-medium' : ''
                  }`}
                >
                  <span className="truncate">{project.name}</span>
                  {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-accent-forest" />}
                </DropdownMenuItem>
              );
            })
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => setIsCreateOpen(true)}
            className="text-accent-forest font-medium"
          >
            <Plus className="h-4 w-4 mr-2" />
            New Project
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Dialog open={isCreateOpen} onOpenChange={setIsCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New Project</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateProject}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="projectName">Project Name</Label>
                <Input
                  id="projectName"
                  placeholder="e.g. Serengeti Camera Traps"
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  autoFocus
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!newProjectName.trim() || creating}>
                {creating ? 'Creating...' : 'Create Project'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
