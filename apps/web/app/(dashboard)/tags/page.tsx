"use client";

import { useState, useEffect } from "react";
import { Tag, Plus, Edit, Trash, MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { 
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger 
} from "@/components/ui/dropdown-menu";
import { fetchTags, createTag, updateTag, deleteTag } from "../../../lib/api";
import { useProject } from "../../../contexts/ProjectContext";
import { toast } from 'sonner';

export default function TagsPage() {
  const { activeProjectId: projectId } = useProject();
  
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [tags, setTags] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [newTagName, setNewTagName] = useState("");
  const [newTagType, setNewTagType] = useState("manual");
  const [tagToEdit, setTagToEdit] = useState<{id: string, name: string, version: number} | null>(null);

  const loadTags = () => {
    if (!projectId) return;
    setLoading(true);
    fetchTags(projectId)
      .then(res => setTags(res.data))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (!projectId) return;
    // Delay load to avoid synchronous setState warning
    const timer = setTimeout(() => {
      loadTags();
    }, 0);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  const handleSaveTag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !newTagName) return;
    try {
      if (tagToEdit) {
        await updateTag(projectId, tagToEdit.id, newTagName, tagToEdit.version);
      } else {
        await createTag(projectId, newTagName, newTagType);
      }
      setIsModalOpen(false);
      setNewTagName("");
      setTagToEdit(null);
      loadTags();
    } catch (err: unknown) {
      console.error(err);
      const error = err as Error;
      if (error.message && error.message.includes('CONFLICT_DUPLICATE')) {
        toast.error('A tag with this name already exists in this project.');
      } else if (error.message && error.message.includes('CONFLICT_STALE_VERSION')) {
        toast.error('Conflict: This tag was changed by someone else. Please refresh.');
      } else {
        toast.error('Failed to save tag');
      }
    }
  };

  const handleDeleteTag = async (tagId: string) => {
    if (!projectId || !confirm('Are you sure you want to delete this tag?')) return;
    try {
      await deleteTag(projectId, tagId);
      loadTags();
    } catch (err) {
      console.error(err);
    }
  };

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-base text-foreground">
      <div className="h-14 border-b border-border-subtle bg-surface flex items-center justify-between px-6 shrink-0">
        <h2 className="font-heading font-semibold text-lg flex items-center">
          <Tag className="h-5 w-5 mr-2 text-accent-forest" /> Tags Management
        </h2>
        <Button size="sm" onClick={() => {
          setTagToEdit(null);
          setNewTagName("");
          setNewTagType("manual");
          setIsModalOpen(true);
        }} className="bg-accent-forest text-white hover:opacity-90">
          <Plus className="h-4 w-4 mr-2" /> Create Tag
        </Button>
      </div>

      <ScrollArea className="flex-1 p-6">
        <div className="max-w-4xl mx-auto space-y-6">
          {loading ? (
            <p className="text-muted-foreground text-center py-10">Loading tags...</p>
          ) : tags.length === 0 ? (
            <div className="text-center py-12 border border-dashed border-border-subtle rounded-xl">
              <Tag className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
              <h3 className="text-lg font-medium text-foreground mb-1">No tags found</h3>
              <p className="text-sm text-muted-foreground max-w-md mx-auto">Create manual tags to organize and categorize your sightings.</p>
            </div>
          ) : (
            <div className="bg-surface border border-border-subtle rounded-lg overflow-hidden shadow-sm">
              <table className="w-full text-sm text-left">
                <thead className="bg-surface-sunken border-b border-border-subtle">
                  <tr>
                    <th className="px-6 py-3 font-medium text-muted-foreground">Tag Name</th>
                    <th className="px-6 py-3 font-medium text-muted-foreground">Type</th>
                    <th className="px-6 py-3 font-medium text-muted-foreground w-16"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {tags.map(tag => (
                    <tr key={tag.id} className="hover:bg-surface-sunken/50 transition-colors">
                      <td className="px-6 py-4 font-medium">{tag.name}</td>
                      <td className="px-6 py-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-medium tracking-wide uppercase ${tag.type === 'auto' ? 'bg-accent-amber/20 text-accent-amber' : 'bg-surface-sunken border border-border-subtle text-muted-foreground'}`}>
                          {tag.type}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger className="h-8 w-8 inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground text-muted-foreground">
                              <MoreHorizontal className="h-4 w-4" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => {
                              setTagToEdit(tag);
                              setNewTagName(tag.name);
                              setIsModalOpen(true);
                            }}>
                              <Edit className="h-4 w-4 mr-2" /> Rename
                            </DropdownMenuItem>
                            <DropdownMenuItem className="text-error focus:bg-error/10" onClick={() => handleDeleteTag(tag.id)}>
                              <Trash className="h-4 w-4 mr-2" /> Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </ScrollArea>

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
                  placeholder="e.g. Needs Review"
                  autoFocus
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button type="submit">{tagToEdit ? 'Save Changes' : 'Create Tag'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
