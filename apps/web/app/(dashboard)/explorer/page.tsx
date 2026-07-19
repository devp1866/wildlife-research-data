"use client";

import { useState, useEffect } from "react";
import { Folder, FolderOpen, Tag, Plus, Image as ImageIcon, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { fetchProjects, fetchFolders, fetchTags, fetchSightings, createManualSighting } from "../../../lib/api";
import { UploadDialog } from "../../../components/upload-dialog";

export default function ExplorerPage() {
  const [projectId, setProjectId] = useState<string | null>(null);
  
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [folders, setFolders] = useState<any[]>([]);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [tags, setTags] = useState<any[]>([]);
  const [activeTags, setActiveTags] = useState<string[]>([]);
  
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [sightings, setSightings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [newSightingNotes, setNewSightingNotes] = useState("");
  const [newSightingFolder, setNewSightingFolder] = useState<string>("");

  const refreshSightings = () => {
    if (!projectId) return;
    fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined)
      .then(res => setSightings(res.data))
      .catch(console.error);
  };

  useEffect(() => {
    let mounted = true;
    fetchProjects().then(data => {
      if (!mounted) return;
      if (data.length > 0) {
        setProjectId(data[0].id);
      } else {
        setLoading(false);
      }
    }).catch(err => {
      console.error(err);
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!projectId) return;
    
    let mounted = true;
    Promise.all([
      fetchFolders(projectId),
      fetchTags(projectId)
    ]).then(([foldersRes, tagsRes]) => {
      if (!mounted) return;
      setFolders(foldersRes.data);
      setTags(tagsRes.data);
      setLoading(false);
    }).catch(console.error);

    return () => { mounted = false; };
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    let mounted = true;
    fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined)
      .then(res => {
        if (mounted) setSightings(res.data);
      })
      .catch(console.error);
    
    return () => { mounted = false; };
  }, [projectId, activeFolder, activeTags]);

  const toggleTag = (tagId: string) => {
    setActiveTags(prev => 
      prev.includes(tagId) ? prev.filter(id => id !== tagId) : [...prev, tagId]
    );
  };

  const handleCreateSighting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) return;
    try {
      await createManualSighting(projectId, {
        notes: newSightingNotes,
        folder_id: newSightingFolder || null
      });
      setIsModalOpen(false);
      setNewSightingNotes("");
      setNewSightingFolder("");
      // Refresh sightings
      const res = await fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined);
      setSightings(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderFolderTree = (folderList: any[], level = 0) => {
    return folderList.map(f => (
      <div key={f.id} className="space-y-1">
        <button 
          className={`w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-md text-sm ${activeFolder === f.id ? 'bg-surface-sunken font-medium text-accent-forest' : 'hover:bg-surface-sunken text-muted-foreground'}`}
          onClick={() => setActiveFolder(f.id)}
        >
          <Folder className="h-4 w-4 text-accent-amber" />
          {f.name}
        </button>
        {f.children && f.children.length > 0 && (
          <div className="ml-4 border-l border-border-subtle pl-2 space-y-1">
            {renderFolderTree(f.children, level + 1)}
          </div>
        )}
      </div>
    ));
  };

  return (
    <div className="flex h-screen overflow-hidden bg-base text-foreground">
      {/* Left Rail: Folder Tree */}
      <div className="w-64 shrink-0 border-r border-border-subtle bg-surface flex flex-col">
        <div className="p-4 border-b border-border-subtle flex justify-between items-center">
          <h2 className="font-heading font-medium">Folders</h2>
        </div>
        <ScrollArea className="flex-1 p-2">
          {loading ? (
            <p className="text-sm text-muted-foreground p-2">Loading...</p>
          ) : (
            <div className="space-y-1">
              <button 
                className={`w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-md text-sm ${!activeFolder ? 'bg-surface-sunken font-medium text-accent-forest' : 'hover:bg-surface-sunken text-muted-foreground'}`}
                onClick={() => setActiveFolder(null)}
              >
                <FolderOpen className="h-4 w-4 text-accent-amber" />
                All Sightings
              </button>
              <div className="ml-4 border-l border-border-subtle pl-2 space-y-1">
                {renderFolderTree(folders)}
              </div>
            </div>
          )}
        </ScrollArea>
      </div>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-base">
        {/* Top Bar: Tag Filters & Sort */}
        <div className="h-14 border-b border-border-subtle bg-surface flex items-center justify-between px-4">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <Tag className="h-4 w-4 text-muted-foreground shrink-0 mr-2" />
            {tags.map(tag => (
              <Badge 
                key={tag.id}
                variant="outline" 
                className={`cursor-pointer ${activeTags.includes(tag.id) ? 'bg-accent-forest text-white' : 'bg-surface-sunken border-border-subtle hover:bg-surface-sunken'}`}
                onClick={() => toggleTag(tag.id)}
              >
                {tag.name}
              </Badge>
            ))}
          </div>
          
          <div className="flex items-center gap-4 ml-4">
            <Button size="sm" variant="outline" onClick={() => setIsUploadModalOpen(true)} className="border-border-subtle bg-surface-sunken hover:bg-surface">
              <UploadCloud className="h-4 w-4 mr-2" /> Upload Media
            </Button>
            <Button size="sm" onClick={() => setIsModalOpen(true)} className="bg-accent-forest text-white hover:opacity-90">
              <Plus className="h-4 w-4 mr-2" /> New Field Note
            </Button>
          </div>
        </div>

        {/* Sighting Grid */}
        <ScrollArea className="flex-1 min-h-0 p-6">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {sightings.map(s => {
              // Parse metadata to extract filename if available
              let filename = null;
              if (s.metadata && typeof s.metadata === 'object' && s.metadata.original_filename) {
                filename = s.metadata.original_filename;
              }
              const title = s.notes || filename || 'Unidentified Media';

              return (
              <div key={s.id} className="border border-border-subtle bg-surface rounded-md overflow-hidden hover:shadow-sm transition group cursor-pointer flex flex-col">
                <div className="aspect-4/3 bg-surface-sunken flex items-center justify-center relative overflow-hidden">
                  {s.mediaUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.mediaUrl} alt="Sighting Media" className="w-full h-full object-cover" />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-muted-foreground/50">
                      <ImageIcon className="h-8 w-8 mb-2" />
                      <span className="text-xs font-medium">Field Note (No Media)</span>
                    </div>
                  )}
                  {s.status === 'needs_review' && <Badge className="absolute top-2 right-2 bg-warning text-white border-none shadow-none text-[10px] px-1.5 py-0">Needs Review</Badge>}
                  {s.status === 'verified' && <Badge className="absolute top-2 right-2 bg-success text-white border-none shadow-none text-[10px] px-1.5 py-0">Verified</Badge>}
                  {s.status === 'unprocessed' && <Badge className="absolute top-2 right-2 bg-surface text-muted-foreground border-border-subtle text-[10px] px-1.5 py-0">Processing...</Badge>}
                </div>
                <div className="p-3">
                  <div className="flex justify-between items-start mb-1">
                    <h3 className="font-heading font-medium truncate text-sm" title={title}>{title}</h3>
                    {s.confidence && <span className="font-mono text-xs text-muted-foreground bg-surface-sunken px-1 rounded ml-2 shrink-0">{s.confidence}</span>}
                  </div>
                  <div className="font-mono text-[10px] text-muted-foreground flex justify-between items-center mt-2">
                    <span>{new Date(s.created_at).toLocaleString()}</span>
                  </div>
                </div>
              </div>
            )})}
            {!loading && sightings.length === 0 && (
              <p className="text-muted-foreground col-span-full">No sightings found for the selected filters.</p>
            )}
          </div>
        </ScrollArea>
      </div>

      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Manual Sighting</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateSighting} className="space-y-4">
            <div className="space-y-2">
              <Label>Notes / Observation</Label>
              <Input value={newSightingNotes} onChange={e => setNewSightingNotes(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button type="submit" className="bg-accent-forest text-white">Save Sighting</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      
      {projectId && (
        <UploadDialog 
          isOpen={isUploadModalOpen} 
          onClose={() => setIsUploadModalOpen(false)} 
          projectId={projectId} 
          folderId={activeFolder || undefined} 
          onUploadComplete={() => {
            setIsUploadModalOpen(false);
            refreshSightings();
          }} 
        />
      )}
    </div>
  );
}
