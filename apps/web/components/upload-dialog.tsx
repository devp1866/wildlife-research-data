"use client";

import { useState, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { UploadCloud, X, FileImage, FileVideo, CheckCircle2, AlertCircle } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getAuthHeaders } from "@/lib/api";
import { toast } from 'sonner';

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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const newFiles = Array.from(e.target.files).map(file => ({
        id: Math.random().toString(36).substring(7),
        file,
        status: 'pending' as FileStatus,
        progress: 0
      }));
      setFiles(prev => [...prev, ...newFiles]);
    }
  };

  const removeFile = (id: string) => {
    setFiles(prev => prev.filter(f => f.id !== id));
  };

  const uploadFile = async (uploadFile: UploadFile): Promise<boolean> => {
    setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'uploading', progress: 0 } : f));
    
    try {
      const headers = await getAuthHeaders();
      const formData = new FormData();
      formData.append('file', uploadFile.file);
      formData.append('empty_frame_policy', emptyFramePolicy);
      if (folderId) {
        formData.append('folder_id', folderId);
      }

      // We use XMLHttpRequest here to track upload progress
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

    // Upload sequentially to avoid overwhelming server and provide smooth progress
    for (const f of pendingFiles) {
      const success = await uploadFile(f);
      if (success) anySuccess = true;
      else anyError = true;
    }
    
    setIsUploading(false);
    
    if (anySuccess) {
      toast.success('Upload complete! Images are being processed in the background.');
      onUploadComplete();
    } else if (anyError) {
      toast.error('Some uploads failed. Please check the list.');
    }

    if (!anyError) {
      handleClose(true);
    }
  };

  const handleClose = (force = false) => {
    if (isUploading && !force) return;
    setFiles([]);
    onClose();
  };

  const getFileIcon = (type: string) => {
    if (type.startsWith('video/')) return <FileVideo className="h-6 w-6 text-accent-forest" />;
    return <FileImage className="h-6 w-6 text-accent-amber" />;
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader>
          <DialogTitle>Upload Media</DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4 my-4">
          <div className="flex gap-4 items-center">
            <Label className="w-40 shrink-0">Empty Frame Policy</Label>
            <Select value={emptyFramePolicy} onValueChange={(val) => val && setEmptyFramePolicy(val as 'keep' | 'discard')}>
              <SelectTrigger>
                <SelectValue placeholder="Select policy" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="keep">Keep Empty Frames</SelectItem>
                <SelectItem value="discard">Discard Empty Frames</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div 
            className="border-2 border-dashed border-border-subtle rounded-lg p-8 flex flex-col items-center justify-center bg-surface-sunken hover:bg-surface cursor-pointer transition-colors"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadCloud className="h-10 w-10 text-muted-foreground mb-2" />
            <p className="text-sm font-medium">Click to select files</p>
            <p className="text-xs text-muted-foreground mt-1">JPEG, PNG, WEBP, MP4 (Max 50MB)</p>
            <input 
              type="file" 
              multiple 
              className="sr-only" 
              ref={fileInputRef} 
              onChange={handleFileSelect} 
              accept="image/jpeg,image/png,image/webp,video/mp4"
            />
          </div>

          {files.length > 0 && (
            <ScrollArea className="h-[250px] border border-border-subtle rounded-md p-2">
              <div className="space-y-2">
                {files.map(f => (
                  <div key={f.id} className="flex items-center gap-3 p-2 bg-surface rounded-md border border-border-subtle relative overflow-hidden">
                    {/* Progress Bar Background */}
                    {f.status === 'uploading' && (
                      <div 
                        className="absolute left-0 top-0 bottom-0 bg-accent-forest/10 transition-all duration-300" 
                        style={{ width: `${f.progress}%` }} 
                      />
                    )}
                    
                    <div className="z-10">{getFileIcon(f.file.type)}</div>
                    
                    <div className="flex-1 min-w-0 z-10">
                      <p className="text-sm font-medium truncate">{f.file.name}</p>
                      <div className="flex items-center gap-2">
                        <p className="text-xs text-muted-foreground">{(f.file.size / 1024 / 1024).toFixed(2)} MB</p>
                        {f.status === 'error' && <span className="text-xs text-warning truncate">- {f.error}</span>}
                      </div>
                    </div>
                    
                    <div className="flex items-center justify-end w-12 z-10">
                      {f.status === 'pending' && !isUploading && (
                        <button onClick={() => removeFile(f.id)} className="text-muted-foreground hover:text-warning"><X className="h-4 w-4" /></button>
                      )}
                      {f.status === 'uploading' && <span className="text-xs font-medium text-accent-forest">{f.progress}%</span>}
                      {f.status === 'success' && <CheckCircle2 className="h-5 w-5 text-success" />}
                      {f.status === 'error' && <AlertCircle className="h-5 w-5 text-warning" />}
                    </div>
                  </div>
                ))}
              </div>
            </ScrollArea>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => handleClose()} disabled={isUploading}>
            Cancel
          </Button>
          <Button 
            onClick={handleUpload} 
            disabled={files.length === 0 || isUploading || files.every(f => f.status === 'success')}
            className="bg-accent-forest text-white"
          >
            {isUploading ? 'Uploading...' : 'Upload'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
