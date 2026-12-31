"use client";

import { useState, useEffect } from "react";
import { useProject } from "@/contexts/ProjectContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AlertTriangle, Trash } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { updateProject, deleteProject } from "@/lib/api";
import { toast } from "sonner";

export function ProjectSettingsPanel() {
  const { activeProject, refreshProjects, setActiveProjectId, projects } = useProject();
  const myRole = activeProject?.role || 'viewer';
  const canEditSettings = ['admin', 'project_lead'].includes(myRole);
  const canDeleteProject = myRole === 'admin';
  
  const [name, setName] = useState("");
  const [emptyFramePolicy, setEmptyFramePolicy] = useState("keep");
  const [timezone, setTimezone] = useState(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    } catch {
      return "UTC";
    }
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{type: 'success' | 'error', text: string} | null>(null);
  
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!activeProject) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setName(activeProject.name);
      setEmptyFramePolicy(((activeProject as unknown) as Record<string, unknown>).empty_frame_policy as string || 'keep');
      setTimezone(activeProject.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    });
    return () => {
      cancelled = true;
    };
  }, [activeProject]);

  if (!activeProject) {
    return <div className="p-4 text-sm text-muted-foreground">Select a project to manage settings.</div>;
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      await updateProject(activeProject.id, { name, empty_frame_policy: emptyFramePolicy, timezone });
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
      toast.error((error as Error).message || 'Failed to delete project');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="p-4 flex flex-col gap-6">
      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`p-3 text-sm rounded-md border ${message.type === 'success' ? 'bg-success/10 border-success/25 text-success' : 'bg-error/10 border-error/25 text-error'}`}
        >
          {message.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="project-name">Project Name</Label>
          <Input 
            id="project-name" 
            value={name} 
            onChange={e => setName(e.target.value)} 
            placeholder="e.g. Serengeti Camera Traps"
            className="bg-surface-sunken border-border-subtle"
            disabled={!canEditSettings}
          />
        </div>

        <div className="space-y-2">
          <Label htmlFor="project-timezone">Default Camera Timezone (IANA)</Label>
          <Input
            id="project-timezone"
            value={timezone}
            onChange={e => setTimezone(e.target.value)}
            placeholder="e.g. Asia/Kolkata or UTC"
            className="bg-surface-sunken border-border-subtle font-mono text-xs"
            disabled={!canEditSettings}
          />
          <p className="text-[10px] text-muted-foreground mt-1 leading-tight">
            Used to interpret camera trap EXIF timestamps, diel activity charts, and Camtrap DP offsets when a camera does not specify its own timezone.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="empty-frame">Empty Frame Policy</Label>
          <select 
            id="empty-frame"
            value={emptyFramePolicy}
            onChange={e => setEmptyFramePolicy(e.target.value)}
            className="flex h-9 w-full rounded-md border border-border-subtle bg-surface-sunken px-3 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!canEditSettings}
          >
            <option value="keep">Keep empty frames</option>
            <option value="discard">Discard empty frames</option>
          </select>
          <p className="text-[10px] text-muted-foreground mt-1 leading-tight">
            If &quot;discard&quot; is selected, images without animals will be permanently deleted during AI processing.
          </p>
        </div>

        {canEditSettings && (
          <Button type="submit" disabled={saving || !name.trim()} size="sm" className="w-full text-xs">
            {saving ? 'Saving...' : 'Save Settings'}
          </Button>
        )}
      </form>

      {canDeleteProject && (
        <>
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
                <Label htmlFor="delete-project-confirm">Type <span className="font-mono font-bold">{activeProject.name}</span> to confirm</Label>
                <Input 
                  id="delete-project-confirm"
                  value={deleteConfirm} 
                  onChange={e => setDeleteConfirm(e.target.value)} 
                  placeholder={activeProject.name}
                />
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setShowDeleteDialog(false)}>Cancel</Button>
                <Button variant="destructive" onClick={handleDelete} disabled={deleting || deleteConfirm !== activeProject.name}>
                  {deleting ? 'Deleting...' : 'Permanently Delete'}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </>
      )}
    </div>
  );
}
