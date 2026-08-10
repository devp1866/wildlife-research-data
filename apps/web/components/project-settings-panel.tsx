"use client";

import { useState, useEffect } from "react";
import { useProject } from "@/contexts/ProjectContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertTriangle, Trash } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { updateProject, deleteProject } from "@/lib/api";

export function ProjectSettingsPanel() {
  const { activeProject, refreshProjects, setActiveProjectId, projects } = useProject();
  
  const [name, setName] = useState("");
  const [emptyFramePolicy, setEmptyFramePolicy] = useState("keep");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{type: 'success' | 'error', text: string} | null>(null);
  
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (activeProject) {
      setName(activeProject.name);
      setEmptyFramePolicy(((activeProject as unknown) as Record<string, unknown>).empty_frame_policy as string || 'keep');
    }
  }, [activeProject]);

  if (!activeProject) {
    return <div className="p-4 text-sm text-muted-foreground">Select a project to manage settings.</div>;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await updateProject(activeProject.id, { name, empty_frame_policy: emptyFramePolicy });
      await refreshProjects();
      setMessage({ type: 'success', text: 'Project updated successfully.' });
    } catch (error: unknown) {
      setMessage({ type: 'error', text: (error as Error).message || 'Failed to update project.' });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (deleteConfirm !== activeProject.name) return;
    setDeleting(true);
    try {
      await deleteProject(activeProject.id);
      
      const remainingProjects = projects.filter(p => p.id !== activeProject.id);
      setActiveProjectId(remainingProjects.length > 0 ? remainingProjects[0].id : null);
      await refreshProjects();
      setShowDeleteDialog(false);
    } catch (error: unknown) {
      alert((error as Error).message || 'Failed to delete project');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4 flex flex-col gap-6">
      {message && (
        <div className={`p-3 text-sm rounded-md ${message.type === 'success' ? 'bg-success/10 text-success' : 'bg-error/10 text-error'}`}>
          {message.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        <div className="space-y-2">
          <Label className="text-xs">Project Name</Label>
          <Input 
            value={name} 
            onChange={(e) => setName(e.target.value)} 
            placeholder="e.g. Serengeti Camera Traps"
            className="h-8 text-sm"
          />
        </div>
        
        <div className="space-y-2">
          <Label className="text-xs">Empty Frame Policy</Label>
          <select 
            value={emptyFramePolicy}
            onChange={(e) => setEmptyFramePolicy(e.target.value)}
            className="w-full h-8 px-2 text-sm border border-border-subtle rounded-md bg-surface text-foreground focus:outline-none focus:ring-1 focus:ring-accent-forest"
          >
            <option value="keep">Keep empty frames</option>
            <option value="discard">Discard empty frames</option>
          </select>
          <p className="text-[10px] text-muted-foreground mt-1 leading-tight">
            If &quot;discard&quot; is selected, images without animals will be permanently deleted during AI processing.
          </p>
        </div>

        <Button type="submit" disabled={saving || !name.trim()} size="sm" className="w-full text-xs">
          {saving ? 'Saving...' : 'Save Settings'}
        </Button>
      </form>

      <div className="border-t border-border-subtle pt-4 mt-auto">
        <Button 
          variant="ghost" 
          onClick={() => setShowDeleteDialog(true)}
          className="w-full text-xs text-error hover:text-error hover:bg-error/10 h-8 justify-start"
        >
          <Trash className="h-3.5 w-3.5 mr-2" /> Delete Project
        </Button>
      </div>

      <Dialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-error flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" /> Delete Project
            </DialogTitle>
          </DialogHeader>
          <DialogDescription>
            This action cannot be undone. This will permanently delete the project <strong className="text-foreground">{activeProject.name}</strong>, 
            along with all sightings, tags, folders, and associated data.
          </DialogDescription>
          <div className="space-y-2 py-4">
            <Label>Type <span className="font-mono font-bold">{activeProject.name}</span> to confirm</Label>
            <Input 
              value={deleteConfirm} 
              onChange={e => setDeleteConfirm(e.target.value)} 
              placeholder={activeProject.name}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>Cancel</Button>
            <Button 
              variant="destructive" 
              onClick={handleDelete}
              disabled={deleteConfirm !== activeProject.name || deleting}
            >
              {deleting ? 'Deleting...' : 'Delete Permanently'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
