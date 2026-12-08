"use client";

import { useState, useEffect, useCallback } from "react";
import { 
  Folder, FolderOpen, Plus, FileText, FileSpreadsheet, File as FileIcon, 
  MoreHorizontal, Edit, Trash, FolderPlus, ChevronRight, ChevronDown,
  Download, Eye
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { 
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { 
  fetchFolders, createFolder, updateFolder, deleteFolder,
  fetchDocuments, uploadDocument, updateDocument, deleteDocument, getDocumentDownloadUrl
} from "../../../lib/api";
import { useProject } from "../../../contexts/ProjectContext";
import { DocumentTableViewer } from "@/components/document-table-viewer";
import { toast } from 'sonner';

interface FolderItem {
  id: string;
  name: string;
  parent_folder_id?: string | null;
  children?: FolderItem[];
  version?: number;
}

interface DocumentItem {
  id: string;
  filename: string;
  file_type: string;
  file_size: number;
  uploaded_at: string;
  tags: string[];
}

// Folder tree node
function FolderNode({ 
  folder, activeFolder, expandedFolders, onSelect, onToggleExpand, onCreateSubfolder,
  onRename, onDelete, onDragOver, onDrop, isDragOver
}: {
  folder: FolderItem;
  activeFolder: string | null;
  expandedFolders: Set<string>;
  onSelect: (id: string) => void;
  onToggleExpand: (id: string) => void;
  onCreateSubfolder: (parentId: string) => void;
  onRename: (folder: { id: string; name: string; version?: number }) => void;
  onDelete: (folderId: string, folderName: string) => void;
  onDragOver: (e: React.DragEvent, folderId: string) => void;
  onDrop: (e: React.DragEvent, folderId: string) => void;
  isDragOver: boolean;
}) {
  const isActive = activeFolder === folder.id;
  const isExpanded = expandedFolders.has(folder.id);
  const hasChildren = folder.children && folder.children.length > 0;

  return (
    <div className="select-none">
      <div
        className={`flex items-center w-full rounded-md transition-colors group ${
          isDragOver ? 'bg-accent-forest/10 ring-1 ring-accent-forest/30' : ''
        }`}
        onDragOver={(e) => onDragOver(e, folder.id)}
        onDrop={(e) => onDrop(e, folder.id)}
      >
        <div 
          className="w-6 h-6 flex items-center justify-center cursor-pointer shrink-0 text-muted-foreground hover:text-foreground"
          onClick={(e) => { e.stopPropagation(); if (hasChildren) onToggleExpand(folder.id); }}
        >
          {hasChildren ? (isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />) : <div className="w-4" />}
        </div>

        <div 
          className={`flex-1 flex items-center gap-2 py-1.5 px-2 cursor-pointer rounded-md ${
            isActive ? 'bg-accent-forest text-white' : 'hover:bg-surface-sunken text-foreground'
          }`}
          onClick={() => onSelect(folder.id)}
        >
          {isExpanded || isActive ? (
            <FolderOpen className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-accent-forest'}`} />
          ) : (
            <Folder className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-accent-amber'}`} />
          )}
          <span className="text-sm truncate font-medium">{folder.name}</span>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger className={`inline-flex shrink-0 items-center justify-center rounded-md text-sm font-medium focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 h-7 w-7 opacity-0 group-hover:opacity-100 transition-opacity ${isActive ? 'text-white hover:bg-accent-forest/80' : 'text-muted-foreground hover:bg-surface-sunken'} mr-1`}>
            <MoreHorizontal className="h-4 w-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-surface border-border-subtle">
            <DropdownMenuItem onClick={() => onCreateSubfolder(folder.id)} className="cursor-pointer">
              <FolderPlus className="h-4 w-4 mr-2" /> New Subfolder
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onRename({ id: folder.id, name: folder.name })} className="cursor-pointer">
              <Edit className="h-4 w-4 mr-2" /> Rename
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-border-subtle" />
            <DropdownMenuItem onClick={() => onDelete(folder.id, folder.name)} className="cursor-pointer text-accent-rust focus:text-accent-rust focus:bg-accent-rust/10">
              <Trash className="h-4 w-4 mr-2" /> Delete Folder
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {isExpanded && hasChildren && (
        <div className="ml-4 pl-2 border-l border-border-subtle mt-1 space-y-1">
          {folder.children!.map(child => (
            <FolderNode 
              key={child.id} 
              folder={child} 
              activeFolder={activeFolder}
              expandedFolders={expandedFolders}
              onSelect={onSelect}
              onToggleExpand={onToggleExpand}
              onCreateSubfolder={onCreateSubfolder}
              onRename={onRename}
              onDelete={onDelete}
              onDragOver={onDragOver}
              onDrop={onDrop}
              isDragOver={false}
            />
          ))}
        </div>
      )}
    </div>
  );
}

const formatSize = (bytes: number) => {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

export default function DocumentsPage() {
  const { activeProjectId } = useProject();
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [activeSort, setActiveSort] = useState<string>('date_desc');
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  // Dialogs
  const [folderDialog, setFolderDialog] = useState<{ isOpen: boolean; parentId?: string | null; editId?: string; version?: number }>({ isOpen: false });
  const [newFolderName, setNewFolderName] = useState('');
  
  const [deleteFolderDialog, setDeleteFolderDialog] = useState<{ isOpen: boolean; id?: string; name?: string }>({ isOpen: false });
  
  const [renameDocDialog, setRenameDocDialog] = useState<{ isOpen: boolean; id?: string; name?: string }>({ isOpen: false });
  const [newDocName, setNewDocName] = useState('');

  const [viewerDoc, setViewerDoc] = useState<{ url: string; downloadUrl: string; filename: string; type: string } | null>(null);

  const loadFolders = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const { data } = await fetchFolders(activeProjectId);
      const buildTree = (parentId: string | null = null): FolderItem[] => {
        return data
          .filter((f: Record<string, unknown>) => f.parent_folder_id === parentId)
          .map((f: Record<string, unknown>) => ({ ...f, children: buildTree(f.id as string) }))
          .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
      };
      setFolders(buildTree(null));
    } catch (error) {
      console.error('Failed to load folders:', error);
    }
  }, [activeProjectId]);

  const loadDocuments = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const data = await fetchDocuments(
        activeProjectId, 
        activeFolder || undefined, 
        undefined, // no tag filtering in documents yet
        activeSort
      );
      setDocuments(data);
    } catch (error) {
      console.error('Failed to load documents:', error);
    }
  }, [activeProjectId, activeFolder, activeSort]);

  useEffect(() => {
    if (activeProjectId) {
      const initFolders = async () => { await loadFolders(); };
      initFolders();
    }
  }, [activeProjectId, loadFolders]);

  useEffect(() => {
    const initDocs = async () => { await loadDocuments(); };
    initDocs();
  }, [loadDocuments]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeProjectId) return;

    setIsUploading(true);
    setUploadError('');
    try {
      await uploadDocument(activeProjectId, file, activeFolder);
      await loadDocuments();
    } catch (error: unknown) {
      setUploadError((error as Error).message || 'Upload failed');
    } finally {
      setIsUploading(false);
      e.target.value = ''; // reset input
    }
  };

  const handleDeleteDocument = async (id: string) => {
    if (!activeProjectId || !confirm('Are you sure you want to delete this document?')) return;
    try {
      await deleteDocument(activeProjectId, id);
      await loadDocuments();
    } catch (error) {
      console.error(error);
    }
  };

  const handleDownloadDocument = async (id: string) => {
    if (!activeProjectId) return;
    try {
      const url = await getDocumentDownloadUrl(activeProjectId, id);
      window.open(url, '_blank');
    } catch (error) {
      console.error(error);
    }
  };

  const handleViewDocument = async (doc: DocumentItem) => {
    if (!activeProjectId) return;
    try {
      const downloadUrl = await getDocumentDownloadUrl(activeProjectId, doc.id);
      const contentUrl = `${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api'}/projects/${activeProjectId}/documents/${doc.id}/content`;
      setViewerDoc({ url: contentUrl, downloadUrl, filename: doc.filename, type: doc.file_type });
    } catch (error) {
      console.error(error);
    }
  };

  const handleCreateOrUpdateFolder = async () => {
    if (!activeProjectId || !newFolderName.trim()) return;
    try {
      if (folderDialog.editId) {
        await updateFolder(activeProjectId, folderDialog.editId, newFolderName, folderDialog.version);
      } else {
        await createFolder(activeProjectId, newFolderName, folderDialog.parentId);
      }
      setFolderDialog({ isOpen: false });
      setNewFolderName('');
      await loadFolders();
    } catch (err) {
      console.error(err);
      const error = err as Error;
      if (error.message && error.message.includes('CONFLICT_DUPLICATE')) {
        toast.error('A folder with this name already exists in this location.');
      } else if (error.message && error.message.includes('CONFLICT_STALE_VERSION')) {
        toast.error('Conflict: This folder was changed by someone else. Please refresh.');
      } else {
        toast.error('Failed to save folder');
      }
    }
  };

  const handleDeleteFolderConfirm = async () => {
    if (!activeProjectId || !deleteFolderDialog.id) return;
    try {
      await deleteFolder(activeProjectId, deleteFolderDialog.id);
      setDeleteFolderDialog({ isOpen: false });
      if (activeFolder === deleteFolderDialog.id) setActiveFolder(null);
      await loadFolders();
    } catch (error) {
      console.error(error);
    }
  };

  const handleRenameDocument = async () => {
    if (!activeProjectId || !renameDocDialog.id || !newDocName.trim()) return;
    try {
      await updateDocument(activeProjectId, renameDocDialog.id, { filename: newDocName });
      setRenameDocDialog({ isOpen: false });
      await loadDocuments();
    } catch (error) {
      console.error(error);
    }
  };

  const toggleFolderExpand = (id: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const getFileIcon = (type: string) => {
    if (type.includes('pdf')) return <FileText className="h-10 w-10 text-accent-rust" />;
    if (type.includes('spreadsheet') || type.includes('excel')) return <FileSpreadsheet className="h-10 w-10 text-accent-forest" />;
    if (type.includes('word')) return <FileText className="h-10 w-10 text-accent-sky" />;
    return <FileIcon className="h-10 w-10 text-muted-foreground" />;
  };

  if (!activeProjectId) return <div className="p-8 flex justify-center items-center h-full">Select a project to view documents</div>;

  return (
    <div className="flex h-full bg-background overflow-hidden">
      {/* Left Sidebar - Folder Tree */}
      <div className="w-64 bg-surface border-r border-border-subtle flex flex-col h-full shrink-0">
        <div className="p-4 border-b border-border-subtle flex items-center justify-between">
          <h2 className="font-heading font-medium text-foreground">Folders</h2>
          <Button variant="ghost" size="icon" onClick={() => setFolderDialog({ isOpen: true })} className="h-8 w-8 text-muted-foreground hover:text-foreground">
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <ScrollArea className="flex-1 p-3">
          <div 
            className={`flex items-center gap-2 py-2 px-3 cursor-pointer rounded-md mb-2 ${
              activeFolder === null ? 'bg-accent-forest text-white' : 'hover:bg-surface-sunken text-foreground'
            }`}
            onClick={() => setActiveFolder(null)}
          >
            <Folder className={`h-4 w-4 ${activeFolder === null ? 'text-white' : 'text-accent-amber'}`} />
            <span className="text-sm font-medium">All Documents</span>
          </div>
          
          <div className="space-y-1">
            {folders.map(folder => (
              <FolderNode 
                key={folder.id} 
                folder={folder} 
                activeFolder={activeFolder}
                expandedFolders={expandedFolders}
                onSelect={setActiveFolder}
                onToggleExpand={toggleFolderExpand}
                onCreateSubfolder={(parentId) => setFolderDialog({ isOpen: true, parentId })}
                onRename={(f) => { setFolderDialog({ isOpen: true, editId: f.id, version: f.version }); setNewFolderName(f.name); }}
                onDelete={(id, name) => setDeleteFolderDialog({ isOpen: true, id, name })}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {}}
                isDragOver={false}
              />
            ))}
          </div>
        </ScrollArea>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
        {/* Toolbar */}
        <div className="h-16 border-b border-border-subtle bg-surface px-6 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-4 overflow-x-auto">
            <DropdownMenu>
              <DropdownMenuTrigger title="Sort" className="inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 border border-border-subtle bg-surface font-normal h-9 px-4 py-2 hover:bg-accent hover:text-accent-foreground">
                Sort: {activeSort.replace('_', ' ')}
                <ChevronDown className="ml-2 h-4 w-4 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="bg-surface border-border-subtle">
                <DropdownMenuItem onClick={() => setActiveSort('date_desc')} className="cursor-pointer">Newest first</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveSort('date_asc')} className="cursor-pointer">Oldest first</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveSort('name_asc')} className="cursor-pointer">Name (A-Z)</DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveSort('type_asc')} className="cursor-pointer">File Type</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {uploadError && <span className="text-sm text-accent-rust">{uploadError}</span>}
            <div className="relative">
              <input type="file" id="doc-upload" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" accept=".pdf,.xlsx,.xls,.docx,.doc,.csv,text/csv" onChange={handleFileUpload} disabled={isUploading} />
              <Button disabled={isUploading} className="bg-accent-forest hover:bg-accent-forest/90 text-white">
                {isUploading ? 'Uploading...' : 'Upload Document'}
              </Button>
            </div>
          </div>
        </div>

        {/* Document Grid */}
        <ScrollArea className="flex-1 p-6">
          {documents.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-[50vh] text-center">
              <div className="w-16 h-16 rounded-full bg-surface-sunken flex items-center justify-center mb-4 border border-border-subtle">
                <FileText className="h-8 w-8 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-heading font-medium text-foreground mb-1">No documents here yet</h3>
              <p className="text-muted-foreground max-w-sm mb-6">
                Upload PDFs, Excel spreadsheets, or Word documents to keep your field notes and data organized.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 pb-20">
              {documents.map(doc => (
                <div key={doc.id} className="group relative bg-surface border border-border-subtle rounded-md overflow-hidden hover:shadow-sm hover:border-accent-forest/50 transition-all flex flex-col h-48">
                  {/* Dedicated Options Dropdown — isolated sibling to prevent any click bubbling into preview */}
                  <div
                    className="absolute top-2 right-2 z-20"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger 
                        title="Options" 
                        aria-label="Document options"
                        className="inline-flex items-center justify-center whitespace-nowrap rounded-md transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 h-8 w-8 bg-surface/90 hover:bg-surface border border-border-subtle shadow-sm text-foreground opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48 bg-surface border-border-subtle z-30">
                        <DropdownMenuItem onClick={() => handleViewDocument(doc)} className="cursor-pointer">
                          <Eye className="h-4 w-4 mr-2" /> View
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleDownloadDocument(doc.id)} className="cursor-pointer">
                          <Download className="h-4 w-4 mr-2" /> Download
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setRenameDocDialog({ isOpen: true, id: doc.id, name: doc.filename }); setNewDocName(doc.filename); }} className="cursor-pointer">
                          <Edit className="h-4 w-4 mr-2" /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuSeparator className="bg-border-subtle" />
                        <DropdownMenuItem onClick={() => handleDeleteDocument(doc.id)} className="cursor-pointer text-accent-rust focus:text-accent-rust focus:bg-accent-rust/10">
                          <Trash className="h-4 w-4 mr-2" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <div className="flex-1 bg-surface-sunken/50 flex flex-col items-center justify-center p-4 cursor-pointer" onClick={() => handleViewDocument(doc)}>
                    {getFileIcon(doc.file_type)}
                  </div>
                  
                  <div className="p-3 bg-surface border-t border-border-subtle flex flex-col justify-between shrink-0 h-16">
                    <h4 className="text-sm font-medium text-foreground truncate" title={doc.filename}>{doc.filename}</h4>
                    <p className="text-xs font-mono text-muted-foreground mt-1 truncate">
                      {new Date(doc.uploaded_at).toLocaleDateString()} · {formatSize(doc.file_size)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ScrollArea>
      </div>

      {/* Dialogs */}
      <Dialog open={folderDialog.isOpen} onOpenChange={(open) => !open && setFolderDialog({ isOpen: false })}>
        <DialogContent className="sm:max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <DialogTitle className="font-heading">{folderDialog.editId ? 'Rename Folder' : 'New Folder'}</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="folder-name" className="text-foreground">Folder Name</Label>
            <Input 
              id="folder-name" 
              value={newFolderName} 
              onChange={(e) => setNewFolderName(e.target.value)} 
              placeholder="e.g. Field Notes 2026" 
              className="mt-2 bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest"
              autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter') handleCreateOrUpdateFolder(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFolderDialog({ isOpen: false })} className="border-border-subtle hover:bg-surface-sunken text-foreground">Cancel</Button>
            <Button onClick={handleCreateOrUpdateFolder} disabled={!newFolderName.trim()} className="bg-accent-forest hover:bg-accent-forest/90 text-white">
              {folderDialog.editId ? 'Save Changes' : 'Create Folder'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleteFolderDialog.isOpen} onOpenChange={(open) => !open && setDeleteFolderDialog({ isOpen: false })}>
        <DialogContent className="sm:max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <DialogTitle className="text-accent-rust flex items-center font-heading">
              <Trash className="h-5 w-5 mr-2" /> Delete Folder
            </DialogTitle>
          </DialogHeader>
          <div className="py-4 text-foreground">
            <p>Are you sure you want to delete <strong>{deleteFolderDialog.name}</strong>?</p>
            <p className="text-sm text-muted-foreground mt-2">
              This will permanently delete the folder and all its contents (including subfolders and documents). This action cannot be undone.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteFolderDialog({ isOpen: false })} className="border-border-subtle hover:bg-surface-sunken text-foreground">Cancel</Button>
            <Button variant="destructive" onClick={handleDeleteFolderConfirm} className="bg-accent-rust hover:bg-accent-rust/90 text-white">Delete Permanently</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      
      <Dialog open={renameDocDialog.isOpen} onOpenChange={(open) => !open && setRenameDocDialog({ isOpen: false })}>
        <DialogContent className="sm:max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <DialogTitle className="font-heading">Rename Document</DialogTitle>
          </DialogHeader>
          <div className="py-4">
            <Label htmlFor="doc-name" className="text-foreground">Filename</Label>
            <Input 
              id="doc-name" 
              value={newDocName} 
              onChange={(e) => setNewDocName(e.target.value)} 
              className="mt-2 bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest"
              autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter') handleRenameDocument(); }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameDocDialog({ isOpen: false })} className="border-border-subtle hover:bg-surface-sunken text-foreground">Cancel</Button>
            <Button onClick={handleRenameDocument} disabled={!newDocName.trim()} className="bg-accent-forest hover:bg-accent-forest/90 text-white">
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!viewerDoc} onOpenChange={(open) => !open && setViewerDoc(null)}>
        <DialogContent className="max-w-[90vw] sm:max-w-[90vw] md:max-w-[90vw] w-full h-[85vh] flex flex-col bg-surface border-border-subtle p-0 overflow-hidden">
          <DialogHeader className="p-4 border-b border-border-subtle shrink-0">
            <DialogTitle className="font-heading text-lg">{viewerDoc?.filename}</DialogTitle>
          </DialogHeader>
          <div className="flex-1 w-full bg-surface-sunken relative overflow-hidden">
            {viewerDoc && (
              <DocumentTableViewer
                url={viewerDoc.url}
                filename={viewerDoc.filename}
                fileType={viewerDoc.type}
                withAuth={true}
                onDownload={() => {
                  if (viewerDoc) window.open(viewerDoc.downloadUrl, '_blank');
                }}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
