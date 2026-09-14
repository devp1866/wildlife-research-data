"use client";

import { useState, useRef, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { UploadCloud, X, FileImage, FileVideo, CheckCircle2, AlertCircle, MapPin } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getAuthHeaders, fetchCameras, Camera } from "@/lib/api";
// getApiUrl is kept in sync with the rest of the app — reads NEXT_PUBLIC_API_URL or proxies via Next.js
const getApiUrl = () => typeof window !== 'undefined' ? '/api' : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api');
import { LocationPicker, LatLng } from "@/components/location-picker";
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

// Location mode: which source is active for this batch
type LocationMode = 'none' | 'camera' | 'manual';

// API URL is now resolved dynamically via getApiUrl() — see import section above

export function UploadDialog({ isOpen, onClose, projectId, folderId, onUploadComplete }: UploadDialogProps) {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [emptyFramePolicy, setEmptyFramePolicy] = useState<'keep' | 'discard'>('keep');
  const [isUploading, setIsUploading] = useState(false);
  const [cameras, setCameras] = useState<Camera[]>([]);

  // Location source — mutually exclusive per batch (Architecture.md §3.7)
  const [locationMode, setLocationMode] = useState<LocationMode>('none');
  const [selectedCameraId, setSelectedCameraId] = useState<string>('none');
  const [manualLocation, setManualLocation] = useState<LatLng | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Load cameras when dialog opens
  useEffect(() => {
    if (!isOpen || !projectId) return;
    fetchCameras(projectId)
      .then(setCameras)
      .catch(() => setCameras([]));
  }, [isOpen, projectId]);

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

      // Location resolution — mutually exclusive per batch (Architecture.md §3.7)
      if (locationMode === 'camera' && selectedCameraId !== 'none') {
        // Camera-linked: sighting inherits camera's location at write-time (§3.6 Path 1)
        formData.append('camera_id', selectedCameraId);
      } else if (locationMode === 'manual' && manualLocation) {
        // Manual location: sent as individual query params; backend stores location_source='manual'
        formData.append('manual_lat', String(manualLocation.lat));
        formData.append('manual_lng', String(manualLocation.lng));
      }
      // 'none': no camera, no manual location → sighting has no location

      // We use XMLHttpRequest here to track upload progress
      return new Promise<boolean>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${getApiUrl()}/projects/${projectId}/sightings/upload`);
        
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
    setSelectedCameraId('none');
    setLocationMode('none');
    setManualLocation(null);
    onClose();
  };

  const getFileIcon = (type: string) => {
    if (type.startsWith('video/')) return <FileVideo className="h-6 w-6 text-accent-forest" />;
    return <FileImage className="h-6 w-6 text-accent-amber" />;
  };

  const selectedCamera = cameras.find(c => c.id === selectedCameraId);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="sm:max-w-150">
        <DialogHeader>
          <DialogTitle>Upload Media</DialogTitle>
        </DialogHeader>
        
        <div className="space-y-4 my-4">
          {/* ── Location source selector ── */}
          <div className="space-y-2">
            <Label className="text-sm font-medium">Location Source</Label>
            <p className="text-xs text-muted-foreground">
              Camera and manual location are mutually exclusive per batch — one or the other, matching the
              location resolution rule.
            </p>
            <div className="flex gap-2 flex-wrap">
              {(["none", "camera", "manual"] as LocationMode[]).map(mode => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setLocationMode(mode)}
                  className={`px-3 py-1.5 rounded-lg text-sm border transition-colors ${
                    locationMode === mode
                      ? mode === 'camera'
                        ? 'bg-accent-forest/10 border-accent-forest text-accent-forest font-medium'
                        : mode === 'manual'
                        ? 'bg-accent-sky/10 border-accent-sky text-accent-sky font-medium'
                        : 'bg-surface-sunken border-border-subtle text-foreground font-medium'
                      : 'bg-white border-border-subtle text-muted-foreground hover:bg-surface-sunken'
                  }`}
                >
                  {mode === 'none' && 'No location'}
                  {mode === 'camera' && '📷 Linked to camera'}
                  {mode === 'manual' && '📍 Set manually'}
                </button>
              ))}
            </div>
          </div>

          {/* ── Camera selector (only shown when mode=camera) ── */}
          {locationMode === 'camera' && (
            <div className="space-y-1.5 pl-3 border-l-2 border-accent-forest/30">
              <Label>Camera</Label>
              <Select
                value={selectedCameraId}
                onValueChange={(val) => setSelectedCameraId(val ?? 'none')}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a camera…" />
                </SelectTrigger>
                <SelectContent>
                  {cameras.length === 0 && (
                    <SelectItem value="none" disabled>No cameras registered</SelectItem>
                  )}
                  {cameras.map(c => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}{c.is_demo ? ' (Demo)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedCamera?.is_demo && (
                <div className="flex items-center gap-1.5">
                  <Badge className="bg-accent-amber/15 text-accent-amber border border-accent-amber/30 text-[10px] px-1.5 py-0">
                    Demo
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    Sightings will be tagged as demo data
                  </span>
                </div>
              )}
              {selectedCamera?.location?.coordinates && (
                <p className="text-xs text-muted-foreground font-mono">
                  Sightings will inherit:{" "}
                  {selectedCamera.location.coordinates[1].toFixed(4)},{" "}
                  {selectedCamera.location.coordinates[0].toFixed(4)}
                </p>
              )}
              {selectedCamera && !selectedCamera.location && (
                <p className="text-xs text-warning">
                  This camera has no location set — sightings will have no coordinates.
                </p>
              )}
            </div>
          )}

          {/* ── Manual location picker (only shown when mode=manual) ── */}
          {locationMode === 'manual' && (
            <div className="space-y-1.5 pl-3 border-l-2 border-accent-sky/30">
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 text-accent-sky" />
                <Label className="text-accent-sky">Manual location for all images in this batch</Label>
              </div>
              <LocationPicker
                value={manualLocation}
                onChange={setManualLocation}
                onClear={() => setManualLocation(null)}
                height="220px"
              />
            </div>
          )}

          {/* Empty frame policy */}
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
            <ScrollArea className="h-62.5 border border-border-subtle rounded-md p-2">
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
