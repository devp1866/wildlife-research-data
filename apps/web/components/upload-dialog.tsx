"use client";

import { useState, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { UploadCloud, X, FileImage, FileVideo, CheckCircle2, AlertCircle } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getAuthHeaders } from "@/lib/api";
import { cn } from "@/lib/utils";

interface UploadDialogProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  folderId?: string;
  onUploadComplete: () => void;
}

type FileStatus = 'pending' | 'uploading' | 'success' | 'error';

interface UploadFile {
  id: string;
  file: File;
  status: FileStatus;
  progress: number;
  error?: string;
}

const API_URL = 'http://localhost:3001/api';

export function UploadDialog({ isOpen, onClose, projectId, folderId, onUploadComplete }: UploadDialogProps) {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [emptyFramePolicy, setEmptyFramePolicy] = useState<'keep' | 'discard'>('keep');
  const [isUploading, setIsUploading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const processSelectedFiles = (selectedFiles: FileList) => {
    // Validate file type and size (Max 50MB) before appending
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4'];
    const maxBytes = 50 * 1024 * 1024; // 50MB

    const newFiles = Array.from(selectedFiles).map(file => {
      let status: FileStatus = 'pending';
      let error: string | undefined = undefined;

      if (!allowedTypes.includes(file.type)) {
        status = 'error';
        error = 'Unsupported file format';
      } else if (file.size > maxBytes) {
        status = 'error';
        error = 'Exceeds 50MB limit';
      }

      return {
        id: Math.random().toString(36).substring(7),
        file,
        status,
        progress: 0,
        error
      };
    });

    setFiles(prev => [...prev, ...newFiles]);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processSelectedFiles(e.target.files);
    }
  };

  // Drag and Drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isUploading) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (!isUploading && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processSelectedFiles(e.dataTransfer.files);
    }
  };

  const removeFile = (id: string) => {
    setFiles(prev => prev.filter(f => f.id !== id));
  };

  const uploadFile = async (uploadFile: UploadFile): Promise<boolean> => {
    // Skip already errored files
    if (uploadFile.status === 'error') return false;

    setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'uploading', progress: 0 } : f));
    
    try {
      const headers = await getAuthHeaders();
      const formData = new FormData();
      formData.append('file', uploadFile.file);
      formData.append('empty_frame_policy', emptyFramePolicy);
      if (folderId) {
        formData.append('folder_id', folderId);
      }

      return new Promise<boolean>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${API_URL}/projects/${projectId}/sightings/upload`);
        
        Object.entries(headers).forEach(([key, value]) => {
          if (key.toLowerCase() !== 'content-type') {
            xhr.setRequestHeader(key, value);
          }
        });

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const progress = Math.round((event.loaded / event.total) * 100);
            setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, progress } : f));
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'success', progress: 100 } : f));
            resolve(true);
          } else {
            let errorMsg = 'Upload failed';
            try {
              const res = JSON.parse(xhr.responseText);
              if (res.error) {
                errorMsg = typeof res.error === 'object' && res.error.message ? res.error.message : String(res.error);
              }
            } catch {
              // Ignore parse error
            }
            setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'error', error: errorMsg } : f));
            resolve(false);
          }
        };

        xhr.onerror = () => {
          setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'error', error: 'Network error' } : f));
          resolve(false);
        };

        xhr.send(formData);
      });
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'error', error: errorMsg } : f));
      return false;
    }
  };

  const handleUpload = async () => {
    setIsUploading(true);
    const pendingFiles = files.filter(f => f.status === 'pending' || f.status === 'error');
    
    let anySuccess = false;
    let anyError = false;

    // Upload sequentially to provide smooth progress tracking
    for (const f of pendingFiles) {
      if (f.error && f.status === 'error') {
        anyError = true;
        continue;
      }
      const success = await uploadFile(f);
      if (success) anySuccess = true;
      else anyError = true;
    }
    
    setIsUploading(false);
    
    if (anySuccess) {
      onUploadComplete();
    }

    // Close only if all files completed successfully
    const currentFiles = files;
    const hasUnsuccessful = currentFiles.some(f => f.status !== 'success');
    if (!hasUnsuccessful && !anyError) {
      handleClose(true);
    }
  };

  const handleClose = (force = false) => {
    if (isUploading && !force) return;
    setFiles([]);
    onClose();
  };

  const getFileIcon = (type: string) => {
    if (type.startsWith('video/')) return <FileVideo className="h-6 w-6 text-accent-forest shrink-0" />;
    return <FileImage className="h-6 w-6 text-accent-amber shrink-0" />;
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="w-full max-w-[90vw] sm:max-w-[550px] rounded-md">
        <DialogHeader>
          <DialogTitle className="font-heading text-lg font-bold text-foreground">Upload Trap Media</DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4 my-3 text-sm">
          <div className="flex flex-col sm:flex-row gap-2 sm:items-center justify-between">
            <Label htmlFor="empty-frame-select" className="text-xs font-semibold text-text-secondary">
              EMPTY FRAME PIPELINE POLICY
            </Label>
            <Select value={emptyFramePolicy} onValueChange={(val) => val && setEmptyFramePolicy(val as 'keep' | 'discard')}>
              <SelectTrigger id="empty-frame-select" className="w-full sm:w-56 h-8 text-xs bg-surface border-border-subtle focus-visible:ring-accent-forest">
                <SelectValue placeholder="Select policy" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="keep">Keep Empty Frames (Audit / Uptime)</SelectItem>
                <SelectItem value="discard">Discard Empty Frames (Storage Save)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Interactive Drag and Drop Panel */}
          <div 
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onClick={() => {
              if (!isUploading) {
                fileInputRef.current?.click();
              }
            }}
            className={cn(
              "border-2 border-dashed rounded-lg p-6 sm:p-8 flex flex-col items-center justify-center cursor-pointer transition-all duration-200 select-none text-center outline-none",
              isDragging 
                ? "border-accent-forest bg-accent-forest/5 text-accent-forest" 
                : "border-border-subtle bg-surface-sunken/60 hover:bg-surface text-text-secondary hover:text-foreground"
            )}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (!isUploading) {
                  fileInputRef.current?.click();
                }
              }
            }}
            aria-label="Drag and drop media files here, or press enter to select files"
          >
            <UploadCloud className={cn("h-10 w-10 mb-2 transition-colors", isDragging ? "text-accent-forest animate-bounce" : "text-text-secondary/60")} />
            <p className="text-xs sm:text-sm font-semibold">Drag files here or click to select</p>
            <p className="text-[11px] text-text-secondary mt-1 max-w-xs">
              Supports JPEG, PNG, WEBP, and MP4 formats. Size limited to 50MB per file.
            </p>
            <input 
              type="file" 
              multiple 
              className="sr-only" 
              ref={fileInputRef} 
              onChange={handleFileSelect} 
              accept="image/jpeg,image/png,image/webp,video/mp4"
              disabled={isUploading}
            />
          </div>

          {/* Files List ScrollArea */}
          {files.length > 0 && (
            <ScrollArea className="h-[200px] border border-border-subtle rounded-md p-2 bg-surface">
              <div className="space-y-2">
                {files.map(f => (
                  <div key={f.id} className="flex items-center gap-3 p-2 bg-base rounded border border-border-subtle/50 relative overflow-hidden">
                    {/* Progress Bar Background */}
                    {f.status === 'uploading' && (
                      <div 
                        className="absolute left-0 top-0 bottom-0 bg-accent-forest/10 transition-all duration-300" 
                        style={{ width: `${f.progress}%` }} 
                      />
                    )}
                    
                    <div className="z-10 shrink-0">{getFileIcon(f.file.type)}</div>
                    
                    <div className="flex-1 min-w-0 z-10">
                      <p className="text-xs font-semibold truncate text-foreground leading-tight" title={f.file.name}>{f.file.name}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <p className="text-[10px] font-mono text-text-secondary">{(f.file.size / 1024 / 1024).toFixed(2)} MB</p>
                        {f.status === 'error' && <span className="text-[10px] text-accent-rust font-semibold truncate">- {f.error}</span>}
                      </div>
                    </div>
                    
                    <div className="flex items-center justify-end w-12 z-10 shrink-0">
                      {f.status === 'pending' && !isUploading && (
                        <button 
                          onClick={(e) => { e.stopPropagation(); removeFile(f.id); }} 
                          className="text-text-secondary hover:text-accent-rust p-1 rounded transition-colors"
                          title="Remove file"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                      {f.status === 'uploading' && <span className="text-[10px] font-mono font-bold text-accent-forest">{f.progress}%</span>}
                      {f.status === 'success' && <CheckCircle2 className="h-4 w-4 text-accent-forest shrink-0" />}
                      {f.status === 'error' && <AlertCircle className="h-4 w-4 text-accent-rust shrink-0" />}
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={() => handleClose()} disabled={isUploading} className="h-9 text-xs">
            Cancel
          </Button>
          <Button 
            onClick={handleUpload} 
            disabled={files.length === 0 || isUploading || files.every(f => f.status === 'success')}
            className="bg-accent-forest text-white hover:bg-accent-forest/90 h-9 text-xs"
          >
            {isUploading ? 'Uploading Batch...' : 'Begin Ingestion'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
