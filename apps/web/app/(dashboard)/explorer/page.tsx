"use client";

import { useState, useEffect } from "react";
import { Folder, FolderOpen, Plus, Image as ImageIcon, UploadCloud, Menu, X, Filter } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { fetchProjects, fetchFolders, fetchTags, fetchSightings, createManualSighting } from "../../../lib/api";
import { UploadDialog } from "../../../components/upload-dialog";
import { TopographyBackground } from "../../../components/topography-bg";
import { cn } from "@/lib/utils";
import Image from "next/image";

const FolderSkeleton = () => (
  <div className="space-y-3 p-2">
    {[1, 2, 3, 4].map(n => (
      <div key={n} className="flex items-center gap-2 animate-pulse">
        <div className="w-4 h-4 bg-border-subtle/50 rounded-sm" />
        <div className="h-4 bg-border-subtle/40 rounded-md w-3/4" />
      </div>
    ))}
  </div>
);

const CardSkeleton = () => (
  <div className="border border-border-subtle bg-surface rounded-md overflow-hidden flex flex-col animate-pulse h-full">
    <div className="aspect-4/3 bg-surface-sunken" />
    <div className="p-3 space-y-2.5">
      <div className="h-4 bg-surface-sunken rounded w-3/4" />
      <div className="h-3 bg-surface-sunken rounded w-1/2" />
      <div className="h-3 bg-surface-sunken rounded w-1/3" />
    </div>
  </div>
);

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
  const [foldersLoading, setFoldersLoading] = useState(true);

  // Responsive sidebar state
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [newSightingNotes, setNewSightingNotes] = useState("");
  const [newSightingFolder, setNewSightingFolder] = useState<string>("");

  const refreshSightings = () => {
    if (!projectId) return;
    setLoading(true);
    fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined)
      .then(res => setSightings(res.data))
      .catch(console.error)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    let mounted = true;
    fetchProjects().then(data => {
      if (!mounted) return;
      if (data.length > 0) {
        setProjectId(data[0].id);
      } else {
        setLoading(false);
        setFoldersLoading(false);
      }
    }).catch(err => {
      console.error(err);
      if (mounted) {
        setLoading(false);
        setFoldersLoading(false);
      }
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!projectId) return;
    
    let mounted = true;
    const timer = setTimeout(() => {
      if (mounted) setFoldersLoading(true);
    }, 0);

    Promise.all([
      fetchFolders(projectId),
      fetchTags(projectId)
    ]).then(([foldersRes, tagsRes]) => {
      clearTimeout(timer);
      if (!mounted) return;
      setFolders(foldersRes.data);
      setTags(tagsRes.data);
    }).catch(console.error)
      .finally(() => {
        clearTimeout(timer);
        if (mounted) setFoldersLoading(false);
      });

    return () => {
      mounted = false;
      clearTimeout(timer);
    };
  }, [projectId]);

  useEffect(() => {
    if (!projectId) return;
    let mounted = true;
    
    const timer = setTimeout(() => {
      if (mounted) setLoading(true);
    }, 0);

    fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined)
      .then(res => {
        clearTimeout(timer);
        if (mounted) setSightings(res.data);
      })
      .catch(console.error)
      .finally(() => {
        clearTimeout(timer);
        if (mounted) setLoading(false);
      });
    
    return () => {
      mounted = false;
      clearTimeout(timer);
    };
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
      refreshSightings();
    } catch (err) {
      console.error(err);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'verified':
        return <Badge className="absolute top-2 right-2 bg-accent-forest text-white border-none shadow-none text-[10px] px-1.5 py-0.5">Verified</Badge>;
      case 'needs_review':
        return <Badge className="absolute top-2 right-2 bg-accent-amber text-white border-none shadow-none text-[10px] px-1.5 py-0.5">Needs Review</Badge>;
      case 'ml_failed':
        return <Badge className="absolute top-2 right-2 bg-accent-rust text-white border-none shadow-none text-[10px] px-1.5 py-0.5">ML Failed</Badge>;
      case 'empty':
        return <Badge className="absolute top-2 right-2 bg-surface-sunken text-text-secondary border-border-subtle text-[10px] px-1.5 py-0.5">Empty Frame</Badge>;
      case 'processing':
      case 'unprocessed':
        return (
          <Badge className="absolute top-2 right-2 bg-accent-sky/10 text-accent-sky border-accent-sky/20 text-[10px] px-1.5 py-0.5 flex items-center gap-1">
            <span className="w-1 h-1 rounded-full bg-accent-sky animate-ping" />
            Processing
          </Badge>
        );
      default:
        return <Badge className="absolute top-2 right-2 bg-surface-sunken text-text-secondary border-border-subtle text-[10px] px-1.5 py-0.5 uppercase">{status}</Badge>;
    }
  };

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderFolderTree = (folderList: any[], level = 0) => {
    return folderList.map(f => (
      <div key={f.id} className="space-y-1">
        <button 
          className={cn(
            "w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors",
            activeFolder === f.id 
              ? 'bg-surface-sunken font-medium text-accent-forest' 
              : 'hover:bg-surface-sunken text-text-secondary'
          )}
          onClick={() => {
            setActiveFolder(f.id);
            setIsSidebarOpen(false); // Close sidebar drawer on mobile
          }}
        >
          <Folder className="h-4 w-4 text-accent-amber shrink-0" />
          <span className="truncate">{f.name}</span>
        </button>
        {f.children && f.children.length > 0 && (
          <div className="ml-3 border-l border-border-subtle/50 pl-2 space-y-1">
            {renderFolderTree(f.children, level + 1)}
          </div>
        )}
      </div>
    ));
  };

  return (
    <div className="flex h-full overflow-hidden bg-base text-foreground relative">
      {/* Mobile Sidebar Toggle Panel Drawer Backdrop */}
      {isSidebarOpen && (
        <div 
          className="md:hidden fixed inset-0 bg-black/40 z-40" 
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Left Rail: Folder Tree */}
      <aside className={cn(
        "w-64 shrink-0 border-r border-border-subtle bg-surface flex flex-col fixed md:relative inset-y-0 left-0 z-50 md:z-auto md:translate-x-0 transition-transform duration-250 ease-in-out",
        isSidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"
      )}>
        <div className="p-4 border-b border-border-subtle flex justify-between items-center bg-surface shrink-0">
          <h2 className="font-heading font-bold text-base tracking-wide flex items-center gap-2 text-foreground">
            <FolderOpen className="h-4 w-4 text-accent-amber" />
            STATION FOLDERS
          </h2>
          <button className="md:hidden p-1 hover:bg-surface-sunken rounded" onClick={() => setIsSidebarOpen(false)}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <ScrollArea className="flex-1 p-2">
          {foldersLoading ? (
            <FolderSkeleton />
          ) : (
            <div className="space-y-1">
              <button 
                className={cn(
                  "w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-md text-sm transition-colors",
                  !activeFolder 
                    ? 'bg-surface-sunken font-medium text-accent-forest' 
                    : 'hover:bg-surface-sunken text-text-secondary'
                )}
                onClick={() => {
                  setActiveFolder(null);
                  setIsSidebarOpen(false);
                }}
              >
                <FolderOpen className="h-4 w-4 text-accent-amber shrink-0" />
                <span>All Sightings</span>
              </button>
              <div className="ml-3 border-l border-border-subtle/50 pl-2 space-y-1">
                {renderFolderTree(folders)}
              </div>
            </div>
          )}
        </ScrollArea>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-base relative">
        {/* Top Bar: Tag Filters & Mobile Drawer Toggle */}
        <header className="h-14 border-b border-border-subtle bg-surface flex items-center justify-between px-4 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-[50%] sm:max-w-[70%]">
            <button 
              className="md:hidden p-1.5 hover:bg-surface-sunken rounded text-text-secondary shrink-0 mr-1"
              onClick={() => setIsSidebarOpen(true)}
              aria-label="Toggle folders menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <Filter className="h-4 w-4 text-text-secondary shrink-0 hidden sm:inline mr-1" />
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {tags.map(tag => (
                <Badge 
                  key={tag.id}
                  variant="outline" 
                  className={cn(
                    "cursor-pointer text-[11px] h-6 font-medium rounded-4xl transition-all border border-border-subtle px-2 py-0.5",
                    activeTags.includes(tag.id) 
                      ? 'bg-accent-forest text-white border-transparent' 
                      : 'bg-surface-sunken hover:bg-surface text-text-secondary'
                  )}
                  onClick={() => toggleTag(tag.id)}
                >
                  {tag.name}
                </Badge>
              ))}
            </div>
          </div>
          
          <div className="flex items-center gap-2 shrink-0">
            <Button 
              size="sm" 
              variant="outline" 
              onClick={() => setIsUploadModalOpen(true)} 
              className="h-8 text-xs border-border-subtle bg-surface-sunken hover:bg-surface"
            >
              <UploadCloud className="h-3.5 w-3.5 mr-1" />
              <span className="hidden sm:inline">Upload Media</span>
              <span className="sm:hidden">Upload</span>
            </Button>
            <Button 
              size="sm" 
              onClick={() => setIsModalOpen(true)} 
              className="h-8 text-xs bg-accent-forest text-white hover:bg-accent-forest/90"
            >
              <Plus className="h-3.5 w-3.5 mr-1" />
              <span className="hidden sm:inline">New Field Note</span>
              <span className="sm:hidden">Note</span>
            </Button>
          </div>
        </header>

        {/* Sighting Grid Container */}
        <ScrollArea className="flex-1 min-h-0 p-4 sm:p-6">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {[1, 2, 3, 4, 5, 6, 7, 8].map(n => <CardSkeleton key={n} />)}
            </div>
          ) : sightings.length === 0 ? (
            /* Beautiful empty state invitation */
            <div className="relative border border-border-subtle/80 bg-surface rounded-md p-12 text-center max-w-lg mx-auto my-12 overflow-hidden shadow-sm flex flex-col items-center justify-center">
              <TopographyBackground />
              <div className="relative z-10 flex flex-col items-center">
                <div className="h-12 w-12 bg-surface-sunken rounded-full flex items-center justify-center text-text-secondary mb-4 border border-border-subtle">
                  <ImageIcon className="h-6 w-6" />
                </div>
                <h3 className="font-heading text-lg font-bold text-foreground mb-2">No sightings observed here</h3>
                <p className="text-text-secondary text-sm mb-6 max-w-sm">
                  {activeFolder 
                    ? "This folder doesn't have any images or notes yet. Ingest media files to run ML predictions."
                    : "Your project has no observations yet. Upload camera-trap batches or record a manual note."}
                </p>
                <div className="flex gap-3">
                  <Button size="sm" onClick={() => setIsUploadModalOpen(true)} className="bg-accent-forest text-white hover:bg-accent-forest/90 h-8 text-xs">
                    <UploadCloud className="h-3.5 w-3.5 mr-1" /> Upload Media
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setIsModalOpen(true)} className="border-border-subtle bg-surface h-8 text-xs">
                    <Plus className="h-3.5 w-3.5 mr-1" /> Add Field Note
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {sightings.map(s => {
                let filename = null;
                if (s.metadata && typeof s.metadata === 'object' && s.metadata.original_filename) {
                  filename = s.metadata.original_filename;
                }
                const title = s.notes || filename || 'Unidentified Sighting';
                
                // Parse PostGIS coordinates if available
                let coords = null;
                if (s.location && s.location.coordinates) {
                  coords = `${s.location.coordinates[1].toFixed(4)}° N, ${s.location.coordinates[0].toFixed(4)}° E`;
                }

                return (
                  <div 
                    key={s.id} 
                    className="border border-border-subtle bg-surface rounded-md overflow-hidden hover:shadow-md focus-within:ring-3 focus-within:ring-ring/50 transition group flex flex-col h-full focus-within:border-ring outline-none"
                    tabIndex={0}
                  >
                    {/* Media frame */}
                    <div className="aspect-4/3 bg-surface-sunken flex items-center justify-center relative overflow-hidden shrink-0 border-b border-border-subtle/30">
                      {s.mediaUrl ? (
                        <Image 
                          src={s.mediaUrl} 
                          alt={title} 
                          fill 
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                          className="object-cover transition-transform duration-300 group-hover:scale-105" 
                          unoptimized
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center text-text-secondary/40 select-none">
                          <ImageIcon className="h-8 w-8 mb-1.5" />
                          <span className="text-[10px] font-mono tracking-wider uppercase">Field Observation</span>
                        </div>
                      )}
                      
                      {getStatusBadge(s.status)}
                    </div>
                    
                    {/* Details content */}
                    <div className="p-3 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        {s.species ? (
                          <div className="flex flex-col">
                            <span className="text-xs font-semibold text-text-primary uppercase tracking-wide truncate" title={s.species.common_name}>
                              {s.species.common_name}
                            </span>
                            <span className="text-[10px] font-mono italic text-text-secondary truncate mt-0.5" title={s.species.scientific_name}>
                              {s.species.scientific_name}
                            </span>
                          </div>
                        ) : (
                          <span className="text-xs text-text-secondary font-medium tracking-wide uppercase italic">
                            Unidentified Media
                          </span>
                        )}
                        
                        <p 
                          className="text-xs text-text-primary line-clamp-2 mt-2 leading-relaxed font-sans" 
                          title={title}
                        >
                          {title}
                        </p>
                      </div>
                      
                      {/* Telemetry data footer */}
                      <div className="pt-2 border-t border-border-subtle/30 flex flex-col gap-1 shrink-0">
                        {coords && (
                          <span className="text-[9px] font-mono text-accent-sky bg-accent-sky/5 border border-accent-sky/20 rounded px-1.5 py-0.5 w-fit select-all truncate">
                            {coords}
                          </span>
                        )}
                        <div className="flex items-center justify-between font-mono text-[9px] text-text-secondary mt-1">
                          <span>{new Date(s.created_at).toLocaleDateString()}</span>
                          {s.confidence != null && (
                            <span className="bg-surface-sunken px-1 rounded border border-border-subtle text-[10px] font-bold text-foreground">
                              {(s.confidence * 100).toFixed(0)}% CONF
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </div>

      {/* Dialog for manual observational sighting */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent className="sm:max-w-[450px]">
          <DialogHeader>
            <DialogTitle className="font-heading text-lg font-bold">Record Sighting</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateSighting} className="space-y-4 my-2">
            <div className="space-y-1.5">
              <Label htmlFor="observation-notes" className="text-xs font-semibold text-text-secondary">
                FIELD NOTES / DESCRIPTION
              </Label>
              <Input 
                id="observation-notes" 
                placeholder="e.g. Adult tiger sighted near stream bed, headed north" 
                value={newSightingNotes} 
                onChange={e => setNewSightingNotes(e.target.value)} 
                required 
                className="bg-surface-sunken border-border-subtle text-foreground focus-visible:ring-accent-forest h-10"
              />
            </div>
            <DialogFooter className="pt-2">
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)} className="h-9">
                Cancel
              </Button>
              <Button type="submit" className="bg-accent-forest text-white hover:bg-accent-forest/90 h-9">
                Save Observation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      
      {/* Batch Ingestion Modal */}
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
