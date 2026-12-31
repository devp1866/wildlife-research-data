"use client";

import { useState, useEffect, useCallback } from "react";
import { Tag, Plus, Edit, Trash, MoreHorizontal, AlertTriangle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle,
  AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { fetchTags, createTag, updateTag, deleteTag } from "../../../lib/api";
import { useProject } from "../../../contexts/ProjectContext";
import { toast } from 'sonner';
import { api } from "../../../lib/api";

interface TagItem {
  id: string;
  name: string;
  type: string;
  version: number;
}

export default function TagsPage() {
  const { activeProjectId: projectId, hasPermission } = useProject();

  const [tags, setTags] = useState<TagItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Create/Edit modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newTagType, setNewTagType] = useState("manual");
  const [tagToEdit, setTagToEdit] = useState<TagItem | null>(null);
  const [saving, setSaving] = useState(false);

  // Delete confirmation
  const [tagToDelete, setTagToDelete] = useState<{ tag: TagItem; sightingCount: number } | null>(null);
  const [loadingDeleteTagId, setLoadingDeleteTagId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const canManage = hasPermission('tags.manage');

  const loadTags = useCallback(() => {
    if (!projectId) return;
    setLoading(true);
    // fetchTags returns the array directly (not { data: [] })
    fetchTags(projectId)
      .then((res: TagItem[] | unknown) => {
        setTags(Array.isArray(res) ? res : []);
      })
      .catch(() => toast.error('Failed to load tags'))
      .finally(() => setLoading(false));
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    const t = setTimeout(loadTags, 0);
    return () => clearTimeout(t);
  }, [projectId, loadTags]);

  const handleSaveTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !newTagName.trim()) return;
    setSaving(true);
    try {
      if (tagToEdit) {
        await updateTag(projectId, tagToEdit.id, newTagName.trim(), tagToEdit.version);
        toast.success('Tag renamed');
      } else {
        await createTag(projectId, newTagName.trim(), newTagType);
        toast.success('Tag created');
      }
      setIsModalOpen(false);
      setNewTagName("");
      setTagToEdit(null);
      loadTags();
    } catch (err: unknown) {
      const error = err as Error;
      if (error.message?.includes('CONFLICT_DUPLICATE')) {
        toast.error('A tag with this name already exists in this project.');
      } else if (error.message?.includes('CONFLICT_STALE_VERSION')) {
        toast.error('Conflict: This tag was changed by someone else. Please refresh.');
      } else {
        toast.error('Failed to save tag');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleRequestDelete = async (tag: TagItem) => {
    if (!projectId) return;
    setLoadingDeleteTagId(tag.id);
    try {
      // Fetch how many sightings use this tag
      const res = await api.get(`/projects/${projectId}/tags/${tag.id}/sighting-count`);
      const count = (res as { data?: { count?: number } }).data?.count ?? 0;
      setTagToDelete({ tag, sightingCount: count });
    } catch {
      // If count endpoint fails, still allow deletion with unknown count
      setTagToDelete({ tag, sightingCount: -1 });
    } finally {
      setLoadingDeleteTagId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!projectId || !tagToDelete) return;
    setDeleting(true);
    try {
      await deleteTag(projectId, tagToDelete.tag.id);
      toast.success(`Tag "${tagToDelete.tag.name}" deleted`);
      setTagToDelete(null);
      loadTags();
    } catch {
      toast.error('Failed to delete tag');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-hidden bg-base text-foreground">
      {/* Header */}
      <div className="min-h-14 border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 py-2 shrink-0">
        <h1 className="font-heading font-semibold text-lg flex items-center">
          <Tag className="h-5 w-5 mr-2 text-accent-forest" /> Tags Management
        </h1>
        {canManage && projectId && (
          <Button size="sm" onClick={() => {
            setTagToEdit(null);
            setNewTagName("");
            setNewTagType("manual");
            setIsModalOpen(true);
          }} className="bg-accent-forest text-white hover:bg-canopy-mid">
            <Plus className="h-4 w-4 mr-2" /> Create Tag
          </Button>
        )}
      </div>

      <ScrollArea className="flex-1 p-4 sm:p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {!projectId ? (
            <div className="text-center py-14 px-4 bg-surface bg-topo-pattern border border-dashed border-border-subtle rounded-md">
              <Tag className="h-10 w-10 mx-auto text-muted-foreground/40 mb-3" />
              <h3 className="text-lg font-heading font-semibold text-foreground mb-1">No Project Selected</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">
                Select a project from the sidebar to manage its tags.
              </p>
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center py-16">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : tags.length === 0 ? (
            <div className="text-center py-14 px-4 bg-surface bg-topo-pattern border border-dashed border-border-subtle rounded-md">
              <Tag className="h-10 w-10 mx-auto text-muted-foreground/40 mb-3" />
              <h3 className="text-lg font-heading font-semibold text-foreground mb-1">No tags yet</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto mb-5">
                Create manual tags to organize and categorize your sightings.
              </p>
              {canManage && (
                <Button size="sm" onClick={() => {
                  setTagToEdit(null);
                  setNewTagName("");
                  setNewTagType("manual");
                  setIsModalOpen(true);
                }} className="bg-accent-forest text-white hover:bg-canopy-mid">
                  <Plus className="h-4 w-4 mr-2" /> Create Tag
                </Button>
              )}
            </div>
          ) : (
            <div className="bg-surface border border-border-subtle rounded-md overflow-hidden shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-surface-sunken border-b border-border-subtle">
                    <tr>
                      <th className="px-4 sm:px-6 py-3 font-medium text-muted-foreground">Tag Name</th>
                      <th className="px-4 sm:px-6 py-3 font-medium text-muted-foreground">Type</th>
                      {canManage && <th className="px-4 sm:px-6 py-3 font-medium text-muted-foreground w-16"><span className="sr-only">Actions</span></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {tags.map(tag => (
                      <tr key={tag.id} className="hover:bg-surface-sunken/50 transition-colors">
                        <td className="px-4 sm:px-6 py-3.5 font-medium">{tag.name}</td>
                        <td className="px-4 sm:px-6 py-3.5">
                          <span className={`px-2 py-0.5 rounded-sm text-[10px] font-medium tracking-wide uppercase ${
                            tag.type === 'auto'
                              ? 'bg-accent-amber/12 text-accent-amber-text border border-accent-amber/25'
                              : 'bg-surface-sunken border border-border-subtle text-muted-foreground'
                          }`}>
                            {tag.type}
                          </span>
                        </td>
                        {canManage && (
                          <td className="px-4 sm:px-6 py-3.5 text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger
                                aria-label={`Options for ${tag.name}`}
                                className="h-8 w-8 inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors hover:bg-surface-sunken text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
                                disabled={loadingDeleteTagId === tag.id}
                              >
                                {loadingDeleteTagId === tag.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onClick={() => {
                                  setTagToEdit(tag);
                                  setNewTagName(tag.name);
                                  setIsModalOpen(true);
                                }}>
                                  <Edit className="h-4 w-4 mr-2" /> Rename
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="text-error focus:bg-error/10"
                                  onClick={() => handleRequestDelete(tag)}
                                >
                                  <Trash className="h-4 w-4 mr-2" /> Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Create / Edit tag dialog */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tagToEdit ? 'Rename Tag' : 'Create New Tag'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSaveTag}>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="tagName">Tag Name</Label>
                <Input
                  id="tagName"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="e.g. Verified Elephant"
                  autoFocus
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!newTagName.trim() || saving}>
                {saving ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Saving…</> : tagToEdit ? 'Save Changes' : 'Create Tag'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation AlertDialog */}
      <AlertDialog open={!!tagToDelete} onOpenChange={open => !open && setTagToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-error">
              <AlertTriangle className="h-5 w-5" /> Delete Tag?
            </AlertDialogTitle>
            <AlertDialogDescription className="text-sm text-muted-foreground space-y-2">
              <span>
                You are about to delete the tag <strong className="text-foreground">&ldquo;{tagToDelete?.tag.name}&rdquo;</strong>.
              </span>
              {tagToDelete && tagToDelete.sightingCount > 0 && (
                <span className="flex items-start gap-1.5 mt-1 text-accent-amber-text font-medium">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>This tag is used on {tagToDelete.sightingCount} sighting{tagToDelete.sightingCount !== 1 ? 's' : ''}. Deleting it will remove it from all of them.</span>
                </span>
              )}
              {tagToDelete && tagToDelete.sightingCount === 0 && (
                <span className="block mt-1">This tag is not used on any sightings.</span>
              )}
              <span className="block mt-1">This action cannot be undone.</span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDelete}
              disabled={deleting}
              className="bg-error hover:bg-error/90 text-white"
            >
              {deleting ? <><Loader2 className="h-4 w-4 animate-spin mr-2" />Deleting…</> : 'Yes, Delete Tag'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
