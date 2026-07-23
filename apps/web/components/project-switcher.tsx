'use client';

import { useProject } from '@/contexts/ProjectContext';
import { 
  DropdownMenu, 
  DropdownMenuContent, 
  DropdownMenuItem, 
  DropdownMenuLabel, 
  DropdownMenuSeparator, 
  DropdownMenuTrigger,
  DropdownMenuGroup
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createProject } from '@/lib/api';

export default function ProjectSwitcher() {
  const { projects, activeProjectId, setActiveProjectId, refreshProjects } = useProject();
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [creating, setCreating] = useState(false);

  const activeProject = projects.find(p => p.id === activeProjectId);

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
    } catch (err) {
      console.error('Failed to create project', err);
      alert('Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className="w-full flex items-center justify-center h-12 text-muted-foreground hover:text-foreground hover:bg-surface-sunken rounded-md transition-colors focus:outline-none focus:ring-1 focus:ring-ring group relative" title={activeProject ? activeProject.name : 'Select Project'}>
          <div className="h-8 w-8 rounded-full bg-accent-forest/10 text-accent-forest flex items-center justify-center font-heading font-bold text-sm">
            {activeProject ? activeProject.name.charAt(0).toUpperCase() : '?'}
          </div>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="right" sideOffset={16} className="w-48">
          <DropdownMenuGroup>
            <DropdownMenuLabel className="text-xs text-muted-foreground">Projects</DropdownMenuLabel>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {projects.map(project => (
            <DropdownMenuItem 
              key={project.id}
              onClick={() => setActiveProjectId(project.id)}
              className={activeProjectId === project.id ? 'bg-accent/10 text-accent font-medium' : ''}
            >
              {project.name}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setIsCreateOpen(true)} className="text-accent-forest font-medium">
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
              <Button type="button" variant="ghost" onClick={() => setIsCreateOpen(false)}>Cancel</Button>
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
