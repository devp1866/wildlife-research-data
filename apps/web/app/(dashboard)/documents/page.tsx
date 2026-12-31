"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { 
  Folder, FolderOpen, Plus, FileText, FileSpreadsheet, File as FileIcon, 
  MoreHorizontal, Edit, Trash, FolderPlus, ChevronRight, ChevronDown,
  Download, Eye, X, Loader2
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from "@/components/ui/alert-dialog";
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
        {hasChildren ? (
          <button
            type="button"
            aria-label={isExpanded ? `Collapse ${folder.name}` : `Expand ${folder.name}`}
            aria-expanded={isExpanded}
            className="w-6 h-6 flex items-center justify-center shrink-0 text-muted-foreground hover:text-foreground rounded-sm"
            onClick={(e) => { e.stopPropagation(); onToggleExpand(folder.id); }}
          >
            {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
          </button>
        ) : (
          <div className="w-6 shrink-0" />
        )}

        <button
          type="button"
          className={`flex-1 flex items-center gap-2 py-1.5 px-2 rounded-md text-left min-w-0 ${
            isActive ? 'bg-accent-forest text-white' : 'hover:bg-surface-sunken text-foreground'
          }`}
          onClick={() => onSelect(folder.id)}
        >
          {isExpanded || isActive ? (
            <FolderOpen className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-accent-forest'}`} />
          ) : (
            <Folder className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-accent-amber-text'}`} />
          )}
          <span className="text-sm truncate font-medium">{folder.name}</span>
        </button>

        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`Folder options for ${folder.name}`}
            className={`inline-flex shrink-0 items-center justify-center rounded-md text-sm font-medium focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 h-7 w-7 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity ${isActive ? 'text-white hover:bg-accent-forest/80' : 'text-muted-foreground hover:bg-surface-sunken'} mr-1`}
          >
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
  const [loadingDocs, setLoadingDocs] = useState(true);
  const [docsError, setDocsError] = useState<string | null>(null);
  const [mobileFoldersOpen, setMobileFoldersOpen] = useState(false);
  const [docToDelete, setDocToDelete] = useState<DocumentItem | null>(null);
  const docFileInputRef = useRef<HTMLInputElement>(null);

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
    setLoadingDocs(true);
    setDocsError(null);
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
      setDocsError('Failed to load documents. Please try again.');
    } finally {
      setLoadingDocs(false);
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
    if (!activeProjectId) return;
    setDocToDelete(null);
    try {
      await deleteDocument(activeProjectId, id);
      toast.success('Document deleted');
      await loadDocuments();
    } catch (error) {
      console.error(error);
      toast.error('Failed to delete document');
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

  if (!activeProjectId) {
    return (
      <div className="p-4 sm:p-8 bg-base bg-topo-pattern flex justify-center items-center h-full">
        <div className="bg-surface border border-border-subtle rounded-md p-8 text-center max-w-sm shadow-xs">
          <FileText className="h-10 w-10 text-muted-foreground/40 mx-auto mb-3" />
          <h3 className="text-lg font-heading font-semibold mb-1">No Project Selected</h3>
          <p className="text-sm text-muted-foreground">Select a project from the sidebar to view documents.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full bg-base overflow-hidden relative">
      {/* Mobile Folder Drawer */}
      {mobileFoldersOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Document folders"
          className="fixed inset-0 z-50 md:hidden flex"
        >
          <div aria-hidden="true" onClick={() => setMobileFoldersOpen(false)} className="fixed inset-0 bg-black/45" />
          <div className="relative z-10 w-72 max-w-[85vw] h-full bg-surface border-r border-border-subtle flex flex-col shadow-xl">
            <div className="p-3 border-b border-border-subtle flex items-center justify-between">
              <h2 className="font-heading font-medium text-foreground text-sm">Folders</h2>
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" aria-label="New folder" onClick={() => { setFolderDialog({ isOpen: true }); setMobileFoldersOpen(false); }} className="h-8 w-8">
                  <Plus className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" aria-label="Close folders" onClick={() => setMobileFoldersOpen(false)} className="h-8 w-8">
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <ScrollArea className="flex-1 p-3">
              <button
                type="button"
                className={`w-full flex items-center gap-2 py-2 px-3 rounded-md mb-2 text-left ${
                  activeFolder === null ? 'bg-accent-forest text-white' : 'hover:bg-surface-sunken text-foreground'
                }`}
                onClick={() => { setActiveFolder(null); setMobileFoldersOpen(false); }}
              >
                <Folder className={`h-4 w-4 ${activeFolder === null ? 'text-white' : 'text-accent-amber-text'}`} />
                <span className="text-sm font-medium">All Documents</span>
              </button>
              <div className="space-y-1">
                {folders.map(folder => (
                  <FolderNode 
                    key={folder.id} 
                    folder={folder} 
                    activeFolder={activeFolder}
                    expandedFolders={expandedFolders}
                    onSelect={(id) => { setActiveFolder(id); setMobileFoldersOpen(false); }}
                    onToggleExpand={toggleFolderExpand}
                    onCreateSubfolder={(parentId) => { setFolderDialog({ isOpen: true, parentId }); setMobileFoldersOpen(false); }}
                    onRename={(f) => { setFolderDialog({ isOpen: true, editId: f.id, version: f.version }); setNewFolderName(f.name); setMobileFoldersOpen(false); }}
                    onDelete={(id, name) => { setDeleteFolderDialog({ isOpen: true, id, name }); setMobileFoldersOpen(false); }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {}}
                    isDragOver={false}
                  />
                ))}
              </div>
            </ScrollArea>
          </div>
        </div>
      )}

      {/* Desktop Left Sidebar - Folder Tree */}
      <div className="hidden md:flex w-60 lg:w-64 bg-surface border-r border-border-subtle flex-col h-full shrink-0">
        <div className="p-4 border-b border-border-subtle flex items-center justify-between">
          <h2 className="font-heading font-medium text-foreground">Folders</h2>
          <Button variant="ghost" size="icon" aria-label="New folder" onClick={() => setFolderDialog({ isOpen: true })} className="h-8 w-8 text-muted-foreground hover:text-foreground">
            <Plus className="h-4 w-4" />
          </Button>
        </div>
        <ScrollArea className="flex-1 p-3">
          <button
            type="button"
            className={`w-full flex items-center gap-2 py-2 px-3 rounded-md mb-2 text-left ${
              activeFolder === null ? 'bg-accent-forest text-white' : 'hover:bg-surface-sunken text-foreground'
            }`}
            onClick={() => setActiveFolder(null)}
          >
            <Folder className={`h-4 w-4 ${activeFolder === null ? 'text-white' : 'text-accent-amber-text'}`} />
            <span className="text-sm font-medium">All Documents</span>
          </button>
          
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
        <div className="min-h-14 border-b border-border-subtle bg-surface px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMobileFoldersOpen(true)}
              className="md:hidden h-9 text-xs border-border-subtle"
              aria-label="Open folders panel"
            >
              <Folder className="h-3.5 w-3.5 mr-1.5 text-accent-forest" /> Folders
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger title="Sort" className="inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 border border-border-subtle bg-surface font-normal h-9 px-3 hover:bg-surface-sunken">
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
            {uploadError && <span role="alert" className="text-xs text-accent-rust">{uploadError}</span>}
            <input
              ref={docFileInputRef}
              type="file"
              id="doc-upload"
              className="sr-only"
              accept=".pdf,.xlsx,.xls,.docx,.doc,.csv,text/csv"
              onChange={handleFileUpload}
              disabled={isUploading}
            />
            <Button
              type="button"
              disabled={isUploading}
              onClick={() => docFileInputRef.current?.click()}
              className="bg-accent-forest hover:bg-canopy-mid text-white h-9"
            >
              {isUploading ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Uploading...</> : 'Upload Document'}
            </Button>
          </div>
        </div>

        {/* Document Grid */}
        <ScrollArea className="flex-1 p-4 sm:p-6">
          {loadingDocs ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-48 rounded-md border border-border-subtle bg-surface animate-pulse" />
              ))}
            </div>
          ) : docsError ? (
            <div role="alert" className="p-4 bg-error/10 border border-error/30 rounded-md text-error text-sm flex flex-wrap items-center justify-between gap-3">
              <span>{docsError}</span>
              <Button size="sm" variant="outline" onClick={loadDocuments} className="border-error/30 text-error hover:bg-error/10">Retry</Button>
            </div>
          ) : documents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center bg-surface bg-topo-pattern border border-dashed border-border-subtle rounded-md">
              <div className="w-14 h-14 rounded-md bg-surface-sunken flex items-center justify-center mb-4 border border-border-subtle">
                <FileText className="h-7 w-7 text-muted-foreground" />
              </div>
              <h3 className="text-lg font-heading font-semibold text-foreground mb-1">No documents here yet</h3>
              <p className="text-sm text-muted-foreground max-w-sm mb-5">
                Upload PDFs, CSVs, Excel spreadsheets, or Word documents to keep your field notes and data organized.
              </p>
              <Button
                type="button"
                onClick={() => docFileInputRef.current?.click()}
                className="bg-accent-forest hover:bg-canopy-mid text-white"
              >
                Upload Document
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4 pb-20">
              {documents.map(doc => (
                <div key={doc.id} className="group relative bg-surface border border-border-subtle rounded-md overflow-hidden hover:shadow-sm hover:border-accent-forest/50 transition-colors flex flex-col h-48">
                  {/* Dedicated Options Dropdown — isolated sibling to prevent any click bubbling into preview */}
                  <div
                    className="absolute top-2 right-2 z-20"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <DropdownMenu>
                      <DropdownMenuTrigger 
                        title="Options" 
                        aria-label={`Options for ${doc.filename}`}
                        className="inline-flex items-center justify-center whitespace-nowrap rounded-md transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 h-8 w-8 bg-surface/95 hover:bg-surface border border-border-subtle shadow-xs text-foreground opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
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
                        <DropdownMenuItem onClick={() => setDocToDelete(doc)} className="cursor-pointer text-accent-rust focus:text-accent-rust focus:bg-accent-rust/10">
                          <Trash className="h-4 w-4 mr-2" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <button
                    type="button"
                    aria-label={`Open ${doc.filename}`}
                    className="flex-1 w-full bg-surface-sunken/50 flex flex-col items-center justify-center p-4 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent-forest"
                    onClick={() => handleViewDocument(doc)}
                  >
                    {getFileIcon(doc.file_type)}
                  </button>
                  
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

      <AlertDialog open={!!docToDelete} onOpenChange={(open) => !open && setDocToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete document?</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to permanently delete <strong className="text-foreground">{docToDelete?.filename}</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => docToDelete && handleDeleteDocument(docToDelete.id)}
              className="bg-accent-rust hover:bg-accent-rust/90 text-white"
            >
              Delete Document
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
