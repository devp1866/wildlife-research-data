"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { 
  UploadCloud, X, FileImage, FileVideo, CheckCircle2, AlertCircle, 
  MapPin, Trash2, Plus, Sparkles, SlidersHorizontal 
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { getAuthHeaders, fetchCameras, Camera } from "@/lib/api";
import { LocationPicker, LatLng } from "@/components/location-picker";
import { toast } from 'sonner';

// Dynamic API URL resolver — matches project convention
const getApiUrl = () => typeof window !== 'undefined' ? '/api' : (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api');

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
  previewUrl?: string;
  error?: string;
}

type LocationMode = 'none' | 'camera' | 'manual';

export function UploadDialog({ isOpen, onClose, projectId, folderId, onUploadComplete }: UploadDialogProps) {
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [emptyFramePolicy, setEmptyFramePolicy] = useState<'keep' | 'discard'>('keep');
  const [isUploading, setIsUploading] = useState(false);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [isDragging, setIsDragging] = useState(false);

  // Location source — mutually exclusive per batch (Architecture.md §3.7)
  const [locationMode, setLocationMode] = useState<LocationMode>('none');
  const [selectedCameraId, setSelectedCameraId] = useState<string>('none');
  const [manualLocation, setManualLocation] = useState<LatLng | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const filesRef = useRef<UploadFile[]>([]);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  // Load cameras when dialog opens
  useEffect(() => {
    if (!isOpen || !projectId) return;
    fetchCameras(projectId)
      .then(setCameras)
      .catch(() => setCameras([]));
  }, [isOpen, projectId]);

  // Clean up object URLs ONLY on unmount (not on every files change, which broke earlier previews)
  useEffect(() => {
    return () => {
      filesRef.current.forEach(f => {
        if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
      });
    };
  }, []);

  const addFilesToQueue = useCallback((incomingFiles: FileList | File[]) => {
    const validFiles = Array.from(incomingFiles).filter(file => {
      const isImage = file.type.startsWith('image/');
      const isVideo = file.type.startsWith('video/');
      return isImage || isVideo;
    });

    if (validFiles.length === 0) {
      toast.error('Please select valid image (JPEG, PNG, WEBP) or MP4 video files.');
      return;
    }

    const newEntries: UploadFile[] = validFiles.map(file => ({
      id: `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      file,
      status: 'pending',
      progress: 0,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined,
    }));

    setFiles(prev => [...prev, ...newEntries]);
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      addFilesToQueue(e.target.files);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const removeFile = (id: string) => {
    setFiles(prev => {
      const target = prev.find(f => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter(f => f.id !== id);
    });
  };

  const clearAllFiles = () => {
    files.forEach(f => {
      if (f.previewUrl) URL.revokeObjectURL(f.previewUrl);
    });
    setFiles([]);
  };

  // Drag and drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      addFilesToQueue(e.dataTransfer.files);
    }
  };

  const uploadFile = async (uploadFile: UploadFile): Promise<boolean> => {
    setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'uploading', progress: 0 } : f));

    try {
      const headers = await getAuthHeaders();
      const mimeType = uploadFile.file.type || 'image/jpeg';

      // Step 1: Request presigned direct-to-S3 POST policy from API
      const presignRes = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/upload-url`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          filename: uploadFile.file.name,
          mime_type: mimeType,
          file_size: uploadFile.file.size,
        }),
      });
      if (!presignRes.ok) {
        const errBody = await presignRes.json().catch(() => ({}));
        const msg = errBody?.error?.message || 'Failed to prepare upload URL';
        setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'error', error: msg } : f));
        return false;
      }

      const presignJson = await presignRes.json();
      const { url: uploadUrl, fields, key, original_filename } = presignJson.data as {
        url: string;
        fields: Record<string, string>;
        key: string;
        original_filename: string;
      };

      // Step 2: Upload directly to S3 / MinIO using presigned POST fields
      const s3Form = new FormData();
      Object.entries(fields).forEach(([k, v]) => s3Form.append(k, v));
      s3Form.append('file', uploadFile.file);

      const s3Ok = await new Promise<boolean>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', uploadUrl);

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            const progress = Math.min(95, Math.round((event.loaded / event.total) * 95));
            setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, progress } : f));
          }
        };

        xhr.onload = () => {
          if (xhr.status >= 200 && xhr.status < 300) {
            resolve(true);
          } else {
            setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'error', error: `Storage upload failed (${xhr.status})` } : f));
            resolve(false);
          }
        };

        xhr.onerror = () => {
          setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'error', error: 'Network error uploading to storage' } : f));
          resolve(false);
        };

        xhr.send(s3Form);
      });

      if (!s3Ok) return false;

      // Step 3: Confirm staged object so ingest worker validates, strips EXIF GPS, hashes, and enqueues ML
      const confirmPayload: Record<string, unknown> = {
        key,
        mime_type: mimeType,
        original_filename,
        empty_frame_policy: emptyFramePolicy,
      };
      if (folderId) confirmPayload.folder_id = folderId;
      if (locationMode === 'camera' && selectedCameraId !== 'none') {
        confirmPayload.camera_id = selectedCameraId;
      } else if (locationMode === 'manual' && manualLocation) {
        confirmPayload.manual_lat = manualLocation.lat;
        confirmPayload.manual_lng = manualLocation.lng;
      }

      const confirmRes = await fetch(`${getApiUrl()}/projects/${projectId}/sightings/confirm`, {
        method: 'POST',
        headers,
        body: JSON.stringify(confirmPayload),
      });

      if (!confirmRes.ok) {
        const errBody = await confirmRes.json().catch(() => ({}));
        const msg = errBody?.error?.message || 'Failed to finalize upload';
        setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'error', error: msg } : f));
        return false;
      }

      setFiles(prev => prev.map(f => f.id === uploadFile.id ? { ...f, status: 'success', progress: 100 } : f));
      return true;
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
      toast.success('Upload complete! MegaDetector V6 & SpeciesNet analysis queued.');
      onUploadComplete();
    } else if (anyError) {
      toast.error('Some uploads failed. Please check the items marked in red.');
    }

    if (!anyError) {
      handleClose(true);
    }
  };

  const handleClose = (force = false) => {
    if (isUploading && !force) return;
    clearAllFiles();
    setSelectedCameraId('none');
    setLocationMode('none');
    setManualLocation(null);
    onClose();
  };

  const selectedCamera = cameras.find(c => c.id === selectedCameraId);

  const totalBytes = useMemo(() => files.reduce((acc, f) => acc + f.file.size, 0), [files]);
  const totalSizeMb = (totalBytes / (1024 * 1024)).toFixed(1);
  const pendingCount = files.filter(f => f.status === 'pending' || f.status === 'error').length;
  const successCount = files.filter(f => f.status === 'success').length;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent 
        className="w-[calc(100%-2rem)] sm:max-w-xl md:max-w-2xl max-h-[88dvh] flex flex-col p-0 gap-0 overflow-hidden bg-surface border border-border-subtle shadow-2xl rounded-md"
        showCloseButton={!isUploading}
      >
        {/* ── Fixed Header (Never scrolls away) ── */}
        <div className="p-4 sm:p-5 pb-4 border-b border-border-subtle flex items-center justify-between shrink-0 bg-surface">
          <div className="flex items-center gap-3 pr-8">
            <div className="h-9 w-9 rounded-md bg-accent-forest/15 text-accent-forest flex items-center justify-center shrink-0">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="sm:text-lg font-heading font-semibold text-foreground">
                Add Sightings &amp; Upload Media
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Upload camera trap photos or burst sequences for automated MegaDetector &amp; SpeciesNet analysis.
              </p>
            </div>
          </div>
        </div>

        {/* ── Scrollable Body Container ── */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Dropzone Area */}
          {files.length === 0 ? (
            <button
              type="button"
              onDragOver={handleDragOver}
              onDragLeave={handleDragLeave}
              onDrop={handleDrop}
              onClick={() => fileInputRef.current?.click()}
              className={`w-full border-2 border-dashed rounded-md p-6 sm:p-8 flex flex-col items-center justify-center text-center cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent-forest ${
                isDragging 
                  ? 'border-accent-forest bg-accent-forest/10' 
                  : 'border-border-subtle bg-surface-sunken hover:bg-surface hover:border-accent-forest/50'
              }`}
            >
              <div className="h-12 w-12 rounded-md bg-surface border border-border-subtle flex items-center justify-center text-accent-forest mb-3 shadow-xs">
                <UploadCloud className="h-6 w-6" />
              </div>
              <h4 className="text-sm font-semibold text-foreground">
                {isDragging ? 'Drop images to add' : 'Click or drag images here to upload'}
              </h4>
              <p className="text-xs text-muted-foreground mt-1 max-w-xs">
                Supports camera trap captures in JPEG, PNG, WEBP, and MP4 up to 50MB per file.
              </p>
              <div className="flex items-center gap-2 mt-4 text-[11px] text-muted-foreground bg-surface px-2.5 py-1 rounded-sm border border-border-subtle">
                <Sparkles className="w-3 h-3 text-accent-forest shrink-0" />
                <span>WebP thumbnails &amp; AI classification auto-generated</span>
              </div>
            </button>
          ) : (
            <div className="space-y-3">
              {/* Compact Add-More Strip */}
              <div
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                className={`border border-dashed rounded-md p-3 flex flex-wrap items-center justify-between gap-2 transition-colors ${
                  isDragging 
                    ? 'border-accent-forest bg-accent-forest/10' 
                    : 'border-border-subtle bg-surface-sunken hover:bg-surface hover:border-accent-forest/40'
                }`}
              >
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex items-center gap-2.5 text-left flex-1 min-w-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-forest"
                >
                  <div className="h-8 w-8 rounded-md bg-surface border border-border-subtle flex items-center justify-center text-accent-forest shrink-0">
                    <Plus className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">
                      {isDragging ? 'Drop to add more files' : 'Click or drop more images to add to batch'}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {files.length} {files.length === 1 ? 'file' : 'files'} selected &bull; {totalSizeMb} MB total
                    </p>
                  </div>
                </button>
                {!isUploading && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={clearAllFiles}
                    className="h-7 text-xs text-muted-foreground hover:text-error hover:bg-error/10 px-2 shrink-0"
                  >
                    <Trash2 className="h-3 w-3 mr-1" /> Clear
                  </Button>
                )}
              </div>

              {/* Selected Files Preview List */}
              <div className="max-h-52 overflow-y-auto space-y-2 pr-1 border border-border-subtle rounded-xl p-2 bg-surface-sunken/40">
                {files.map(f => (
                  <div 
                    key={f.id} 
                    className="flex items-center gap-3 p-2 bg-surface rounded-lg border border-border-subtle relative overflow-hidden group shadow-2xs"
                  >
                    {/* Live Progress Bar Layer */}
                    {f.status === 'uploading' && (
                      <div 
                        className="absolute left-0 top-0 bottom-0 bg-accent-forest/15 transition-all duration-300" 
                        style={{ width: `${f.progress}%` }} 
                      />
                    )}

                    {/* Image Thumbnail / Icon */}
                    <div className="h-10 w-10 rounded-md overflow-hidden bg-surface-sunken shrink-0 border border-border-subtle flex items-center justify-center z-10">
                      {f.previewUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img 
                          src={f.previewUrl} 
                          alt={f.file.name} 
                          className="w-full h-full object-cover" 
                        />
                      ) : f.file.type.startsWith('video/') ? (
                        <FileVideo className="h-5 w-5 text-accent-forest" />
                      ) : (
                        <FileImage className="h-5 w-5 text-accent-amber" />
                      )}
                    </div>

                    {/* File Meta */}
                    <div className="flex-1 min-w-0 z-10">
                      <p className="text-xs font-medium text-foreground truncate" title={f.file.name}>
                        {f.file.name}
                      </p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] text-muted-foreground font-mono">
                          {(f.file.size / 1024 / 1024).toFixed(2)} MB
                        </span>
                        {f.status === 'error' && (
                          <span className="text-[10px] text-error font-medium truncate">
                            • {f.error}
                          </span>
                        )}
                        {f.status === 'success' && (
                          <span className="text-[10px] text-success font-medium">
                            • Sighting created
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Status / Action */}
                    <div className="flex items-center justify-end shrink-0 z-10 pr-1">
                      {f.status === 'pending' && !isUploading && (
                        <button 
                          type="button"
                          onClick={() => removeFile(f.id)} 
                          className="text-muted-foreground/70 hover:text-error transition-colors p-1 rounded-sm"
                          aria-label={`Remove ${f.file.name}`}
                          title="Remove file"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      )}
                      {f.status === 'uploading' && (
                        <span className="text-xs font-mono font-semibold text-accent-forest">
                          {f.progress}%
                        </span>
                      )}
                      {f.status === 'success' && (
                        <CheckCircle2 className="h-4 w-4 text-success" />
                      )}
                      {f.status === 'error' && (
                        <AlertCircle className="h-4 w-4 text-error" />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Hidden File Input */}
          <input 
            type="file" 
            multiple 
            className="sr-only" 
            ref={fileInputRef} 
            onChange={handleFileSelect} 
            accept="image/jpeg,image/png,image/webp,video/mp4"
          />

          {/* ── Batch Sighting Configuration ── */}
          <div className="pt-2 border-t border-border-subtle space-y-4">
            {/* Location Source Section */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5 text-accent-forest" />
                  Location Source
                </Label>
                <span className="text-[11px] text-muted-foreground">
                  Applied to all images in this upload
                </span>
              </div>

              {/* Segmented Mode Picker */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {(["none", "camera", "manual"] as LocationMode[]).map(mode => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={locationMode === mode}
                    onClick={() => setLocationMode(mode)}
                    className={`px-3 py-2 rounded-md text-xs border text-left transition-colors ${
                      locationMode === mode
                        ? mode === 'camera'
                          ? 'bg-accent-forest/10 border-accent-forest text-accent-forest font-semibold'
                          : mode === 'manual'
                          ? 'bg-accent-sky/10 border-accent-sky text-accent-sky font-semibold'
                          : 'bg-surface-sunken border-foreground/40 text-foreground font-semibold'
                        : 'bg-surface border-border-subtle text-muted-foreground hover:bg-surface-sunken hover:text-foreground'
                    }`}
                  >
                    <div className="font-medium">
                      {mode === 'none' && 'No Location'}
                      {mode === 'camera' && 'Linked Camera'}
                      {mode === 'manual' && 'Manual GPS'}
                    </div>
                    <div className="text-[10px] opacity-75 mt-0.5 truncate">
                      {mode === 'none' && 'Extract from EXIF'}
                      {mode === 'camera' && 'Inherit station coords'}
                      {mode === 'manual' && 'Pick on interactive map'}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Camera Selector (When Linked Camera active) */}
            {locationMode === 'camera' && (
              <div className="space-y-2 p-3 bg-surface-sunken/60 border border-accent-forest/20 rounded-xl">
                <Label className="text-xs font-medium">Select Camera Deployment</Label>
                <Select
                  value={selectedCameraId}
                  onValueChange={(val) => setSelectedCameraId(val ?? 'none')}
                >
                  <SelectTrigger className="h-9 text-xs bg-surface border-border-subtle">
                    <SelectValue placeholder="Select a camera station…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-56">
                    {cameras.length === 0 && (
                      <SelectItem value="none" disabled>No cameras registered in project</SelectItem>
                    )}
                    {cameras.map(c => (
                      <SelectItem key={c.id} value={c.id} className="text-xs">
                        {c.name}{c.is_demo ? ' (Demo)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {selectedCamera?.location?.coordinates && (
                  <p className="text-[11px] text-muted-foreground font-mono flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-accent-forest" />
                    Coordinates: {selectedCamera.location.coordinates[1].toFixed(5)}, {selectedCamera.location.coordinates[0].toFixed(5)}
                  </p>
                )}
                {selectedCamera?.is_demo && (
                  <Badge className="bg-accent-amber/15 text-accent-amber-text border border-accent-amber/30 text-[10px] px-1.5 py-0">
                    Demo Camera — Uploaded sightings will inherit demo flag
                  </Badge>
                )}
              </div>
            )}

            {/* Manual Location Picker (When Manual GPS active) */}
            {locationMode === 'manual' && (
              <div className="space-y-2 p-3 bg-surface-sunken/60 border border-accent-sky/20 rounded-xl">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-medium text-accent-sky flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-accent-sky" />
                    Click map to place coordinates
                  </Label>
                  {manualLocation && (
                    <span className="text-[10px] font-mono text-muted-foreground">
                      {manualLocation.lat.toFixed(4)}, {manualLocation.lng.toFixed(4)}
                    </span>
                  )}
                </div>
                <LocationPicker
                  value={manualLocation}
                  onChange={setManualLocation}
                  onClear={() => setManualLocation(null)}
                  height="180px"
                />
              </div>
            )}

            {/* Empty Frame Policy Control */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 bg-surface-sunken/40 border border-border-subtle rounded-md">
              <div>
                <Label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5 text-muted-foreground" />
                  Empty Frame AI Policy
                </Label>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Action when MegaDetector detects no animal, human, or vehicle
                </p>
              </div>
              <Select 
                value={emptyFramePolicy} 
                onValueChange={(val) => val && setEmptyFramePolicy(val as 'keep' | 'discard')}
              >
                <SelectTrigger className="h-8 text-xs w-full sm:w-44 bg-surface border-border-subtle">
                  <SelectValue placeholder="Select policy" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="keep" className="text-xs">Keep &amp; Tag Empty</SelectItem>
                  <SelectItem value="discard" className="text-xs">Discard Automatically</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>

        {/* ── Fixed Footer ── */}
        <div className="p-4 px-4 sm:px-5 border-t border-border-subtle bg-surface-sunken/60 flex flex-wrap items-center justify-between gap-3 shrink-0 z-10">
          <div className="text-xs text-muted-foreground">
            {files.length > 0 ? (
              <span className="font-medium text-foreground">
                {pendingCount > 0 ? `${pendingCount} to upload` : 'All uploaded'} &bull; {successCount} completed
              </span>
            ) : (
              <span>Add at least one file to upload</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Button 
              type="button"
              variant="outline" 
              size="sm"
              onClick={() => handleClose()} 
              disabled={isUploading}
              className="h-8.5 px-4 text-xs border-border-subtle hover:bg-surface"
            >
              Cancel
            </Button>
            <Button 
              type="button"
              size="sm"
              onClick={handleUpload} 
              disabled={files.length === 0 || isUploading || files.every(f => f.status === 'success')}
              className="h-8.5 px-5 text-xs bg-accent-forest hover:bg-accent-forest/90 text-white font-medium shadow-xs"
            >
              {isUploading ? (
                <span className="flex items-center gap-1.5">
                  <div className="h-3.5 w-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  Uploading...
                </span>
              ) : (
                <span className="flex items-center gap-1.5">
                  <UploadCloud className="h-3.5 w-3.5" />
                  Upload {files.length > 0 ? `(${files.length})` : ''}
                </span>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
