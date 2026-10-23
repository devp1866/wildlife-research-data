'use client';

import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useState, useEffect } from 'react';
import { updateSighting, deleteSighting, assignTagToSighting, removeTagFromSighting, verifySighting, rescanSighting, fetchCameras, Camera } from '@/lib/api';
import { useRouter } from 'next/navigation';
import { 
  X, Trash2, Edit3, Check, ExternalLink, Tag,
  BarChart2, FileText, AlertTriangle, Calendar, Hash, RefreshCw, MapPin, Camera as CameraIcon,
  MessageSquare, Scan, Eye, EyeOff
} from 'lucide-react';
import { toast } from 'sonner';
import { LocationPicker, LatLng } from './location-picker';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSightingSelection } from '@/contexts/SightingSelectionContext';
import { SightingComments } from './sighting-comments';
import { useProject } from '@/contexts/ProjectContext';

interface TagItem { id: string; name: string; type?: string; }

interface Sighting {
  id: string;
  created_at: string;
  notes?: string;
  status: string;
  mediaUrl?: string | null;
  version?: number;
  s3_object_key?: string;
  metadata?: {
    classification?: {
      species?: string;
      confidence?: number;
      top5?: Array<{ label: string; confidence: number }>;
    };
    detection?: {
      animal_detected?: boolean;
      max_confidence?: number;
      boxes?: Array<{ x1: number; y1: number; x2: number; y2: number; confidence: number }>;
    };
    original_filename?: string;
    verified_species?: string;
  };
  tags?: string[]; // array of tag IDs
  camera_id?: string;
  location?: { coordinates?: [number, number] };
  location_source?: string;
  cameras?: { name: string, is_demo: boolean };
}

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  needs_review: { label: 'Needs Review', color: 'bg-warning text-white' },
  auto_tagged:  { label: 'Auto Tagged',  color: 'bg-accent-forest text-white' },
  verified:     { label: 'Verified',     color: 'bg-success text-white' },
  empty:        { label: 'Empty Frame',  color: 'bg-muted text-muted-foreground' },
  ml_failed:    { label: 'ML Failed',    color: 'bg-error text-white' },
  processing:   { label: 'Processing',   color: 'bg-surface-sunken text-muted-foreground' },
  unprocessed:  { label: 'Processing',   color: 'bg-surface-sunken text-muted-foreground' },
};

export function SightingDetailModal({ 
  sighting, projectId, isOpen, onClose, onUpdated, onDelete, projectTags = []
}: { 
  sighting: Sighting | null; 
  projectId: string;
  isOpen: boolean; 
  onClose: () => void;
  onUpdated?: () => void;
  onDelete?: () => void;
  projectTags?: TagItem[];
}) {
  const router = useRouter();
  const { navigationContext, selectSighting } = useSightingSelection();
  const { activeProject, hasPermission } = useProject();
  const myRole = activeProject?.role || 'viewer';
  
  // Baseline edit rights (notes, applying tags)
  const canEdit = myRole !== 'viewer';
  
  // Specific permissions
  const canDelete = hasPermission('sightings.delete');
  const canVerify = hasPermission('sightings.verify');
  const canEditLocation = hasPermission('map.edit_location');

  const [isEditing, setIsEditing] = useState(false);
  const [notes, setNotes] = useState(sighting?.notes || '');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [sightingTags, setSightingTags] = useState<string[]>(sighting?.tags || []);
  const [addingTag, setAddingTag] = useState(false);
  const [tagLoading, setTagLoading] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'ai' | 'notes' | 'comments' | 'tags' | 'location'>('ai');
  const [showBoxes, setShowBoxes] = useState(true);
  const [correction, setCorrection] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [rescanning, setRescanning] = useState(false);

  // Location edit state
  const [isEditingLocation, setIsEditingLocation] = useState(false);
  const [locationMode, setLocationMode] = useState<'none' | 'camera' | 'manual'>('none');
  const [selectedCameraId, setSelectedCameraId] = useState<string>('none');
  const [manualLocation, setManualLocation] = useState<LatLng | null>(null);
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [savingLocation, setSavingLocation] = useState(false);
  const [prevSightingId, setPrevSightingId] = useState<string | null>(null);

  if (sighting && sighting.id !== prevSightingId) {
    setPrevSightingId(sighting.id);
    setNotes(sighting.notes || '');
    setSightingTags(sighting.tags || []);
    setIsEditing(false);
    setIsEditingLocation(false);
    setShowDeleteConfirm(false);
  }

  // Load cameras for location edit
  useEffect(() => {
    if (!isOpen || !projectId) return;
    fetchCameras(projectId)
      .then(setCameras)
      .catch(() => setCameras([]));
  }, [isOpen, projectId]);

  // Media URL is now fetched by the centralized context and passed in sighting.mediaUrl
  const mediaUrl = sighting?.mediaUrl || null;

  if (!sighting) return null;

  const metadata = sighting.metadata || {};
  const cls = metadata.classification || {};
  const detection = metadata.detection || {};
  const filename = metadata.original_filename || sighting.id.slice(0, 16);
  const aiSpecies = cls.species || null;
  const confidence = cls.confidence != null ? (cls.confidence * 100).toFixed(1) : null;
  const top5 = cls.top5 || [];
  const statusCfg = STATUS_CONFIG[sighting.status] || { label: sighting.status, color: 'bg-surface' };
  const needsReview = sighting.status === 'needs_review';

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateSighting(projectId, sighting.id, { notes, version: sighting.version });
      setIsEditing(false);
      onUpdated?.();
    } catch (err) {
      console.error(err);
      const error = err as Error;
      if (error.message && error.message.includes('CONFLICT_STALE_VERSION')) {
        toast.error('Conflict: This sighting was updated by someone else. Please refresh to see the latest data.');
      } else {
        toast.error('Failed to save changes');
      }
    } finally {
      setSaving(false);
    }
  };


  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteSighting(projectId, sighting.id);
      onClose();
      onDelete?.();
    } catch (err) {
      console.error(err);
    } finally {
      setDeleting(false);
    }
  };

  const handleAddTag = async (tagId: string) => {
    if (sightingTags.includes(tagId)) return;
    setTagLoading(tagId);
    try {
      await assignTagToSighting(projectId, sighting.id, tagId);
      setSightingTags(prev => [...prev, tagId]);
    } catch (err) { console.error(err); }
    finally { setTagLoading(null); setAddingTag(false); }
  };

  const handleRemoveTag = async (tagId: string) => {
    try {
      setTagLoading(tagId);
      await removeTagFromSighting(projectId, sighting.id, tagId);
      setSightingTags(prev => prev.filter(id => id !== tagId));
      if (onUpdated) onUpdated();
    } catch {
      alert('Failed to remove tag');
    } finally {
      setTagLoading(null);
    }
  };

  const handleCorrect = async (correctedSpecies: string) => {
    try {
      setCorrecting(true);
      await verifySighting(projectId, sighting.id, correctedSpecies, sighting.version);
      setCorrection("");
      if (onUpdated) onUpdated();
    } catch (err) {
      console.error(err);
      const error = err as Error;
      if (error.message && (error.message.includes('changed by someone else') || error.message.includes('CONFLICT_STALE_VERSION'))) {
        toast.error('Conflict: This sighting was updated by someone else. Please refresh to see the latest data.');
      } else {
        alert('Failed to correct sighting');
      }
    } finally {
      setCorrecting(false);
    }
  };

  const handleRescan = async () => {
    try {
      setRescanning(true);
      await rescanSighting(projectId, sighting.id);
      if (onUpdated) onUpdated();
      onClose(); // Close modal on success to see it in explorer as "processing"
    } catch (err) {
      console.error(err);
      alert('Failed to rescan sighting');
    } finally {
      setRescanning(false);
    }
  };

  const handleSaveLocation = async () => {
    setSavingLocation(true);
    try {
      const payload: { camera_id?: string | null, location?: { lat: number, lng: number } | null, version?: number } = { version: sighting.version };
      
      if (locationMode === 'none') {
        payload.camera_id = null;
        payload.location = null;
      } else if (locationMode === 'camera') {
        payload.camera_id = selectedCameraId === 'none' ? null : selectedCameraId;
        // Don't send explicit location to allow fallback to camera
      } else if (locationMode === 'manual') {
        // Keep current camera linked if any, but override location
        if (manualLocation) {
          payload.location = manualLocation;
        } else {
          // They selected manual but didn't pick a point, treat as none
          payload.location = null;
        }
      }

      await updateSighting(projectId, sighting.id, payload);
      setIsEditingLocation(false);
      onUpdated?.();
    } catch (err) {
      console.error(err);
      const error = err as Error;
      if (error.message && (error.message.includes('changed by someone else') || error.message.includes('CONFLICT_STALE_VERSION'))) {
        toast.error('Conflict: This sighting was updated by someone else. Please refresh to see the latest data.');
      } else {
        toast.error('Failed to update location');
      }
    } finally {
      setSavingLocation(false);
    }
  };

  const startEditingLocation = () => {
    setIsEditingLocation(true);
    if (sighting.location_source === 'manual' && sighting.location?.coordinates) {
      setLocationMode('manual');
      setManualLocation({ lat: sighting.location.coordinates[1], lng: sighting.location.coordinates[0] });
    } else if (sighting.location_source === 'camera' && sighting.camera_id) {
      setLocationMode('camera');
      setSelectedCameraId(sighting.camera_id);
    } else if (sighting.camera_id) {
      setLocationMode('camera');
      setSelectedCameraId(sighting.camera_id);
    } else {
      setLocationMode('none');
      setSelectedCameraId('none');
    }
  };

  const availableTags = projectTags.filter(t => !sightingTags.includes(t.id));

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        style={{ maxWidth: '56rem', width: '90vw' }}
        className="block! p-0! bg-base! ring-0! overflow-hidden border border-border-subtle rounded-xl"
      >
        <div className="flex w-full h-[75vh] max-h-160">

          {/* ── Image Panel ── */}
          <div className="flex-1 bg-[#0a0a0a] relative overflow-hidden min-w-0 flex items-center justify-center p-3 select-none">
            {mediaUrl ? (
              <div className="relative inline-flex items-center justify-center max-w-full max-h-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img 
                  key={mediaUrl} // Force re-render for transition
                  src={mediaUrl} 
                  alt="Sighting"
                  className="max-w-full max-h-[72vh] w-auto h-auto object-contain rounded shadow-lg animate-in fade-in duration-300"
                />

                {/* Multi-species detection bounding box overlay */}
                {showBoxes && detection.boxes && detection.boxes.map((box, idx) => {
                  const left = Math.max(0, Math.min(100, box.x1 * 100));
                  const top = Math.max(0, Math.min(100, box.y1 * 100));
                  const width = Math.max(0, Math.min(100 - left, (box.x2 - box.x1) * 100));
                  const height = Math.max(0, Math.min(100 - top, (box.y2 - box.y1) * 100));
                  return (
                    <div
                      key={idx}
                      style={{
                        position: 'absolute',
                        left: `${left}%`,
                        top: `${top}%`,
                        width: `${width}%`,
                        height: `${height}%`,
                      }}
                      className="border-2 border-emerald-400 bg-emerald-500/15 pointer-events-none rounded shadow-sm z-10 transition-all"
                    >
                      <span className="absolute -top-5 left-0 bg-emerald-700/90 backdrop-blur-xs text-white text-[10px] font-semibold px-1.5 py-0.5 rounded shadow whitespace-nowrap">
                        {aiSpecies ? `${aiSpecies} ` : 'Animal '}{(box.confidence * 100).toFixed(0)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="absolute inset-0 bg-[#0a0a0a] flex items-center justify-center">
                <div className="w-8 h-8 rounded-full border-4 border-accent-forest border-t-transparent animate-spin opacity-50" />
              </div>
            )}

            {/* Bounding box toggle button */}
            {detection.boxes && detection.boxes.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBoxes(!showBoxes)}
                title={showBoxes ? "Hide Detection Boxes" : "Show Detection Boxes"}
                className="absolute bottom-4 left-4 z-10 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/60 hover:bg-black/80 backdrop-blur-sm text-white text-xs font-medium border border-white/10 transition-colors shadow-lg"
              >
                {showBoxes ? <Eye className="h-3.5 w-3.5 text-emerald-400" /> : <EyeOff className="h-3.5 w-3.5 text-muted-foreground" />}
                <span>Boxes ({detection.boxes.length})</span>
              </button>
            )}

            {/* Status badge and navigation overlay */}
            <div className="absolute top-4 left-4 flex flex-col gap-2 z-10">
              <Badge className={`${statusCfg.color} border-none shadow-lg text-xs w-fit`}>
                {statusCfg.label}
              </Badge>
              {navigationContext && navigationContext.clusterSightings.length > 1 && (
                <div className="bg-black/60 text-white text-xs px-2.5 py-1.5 rounded-lg flex items-center gap-3 backdrop-blur-sm shadow-lg w-fit">
                   <span className="font-medium">{navigationContext.currentIndex + 1} of {navigationContext.clusterSightings.length}</span>
                   <div className="flex gap-0.5 border-l border-white/20 pl-2">
                     <button 
                       disabled={navigationContext.currentIndex === 0}
                       onClick={(e) => {
                         e.stopPropagation();
                         selectSighting(navigationContext.clusterSightings[navigationContext.currentIndex - 1], undefined, { ...navigationContext, currentIndex: navigationContext.currentIndex - 1 });
                       }}
                       className="hover:bg-white/20 p-1 rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                     >
                       <svg width="14" height="14" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M8.84182 3.13514C9.04327 3.32401 9.05348 3.64042 8.86462 3.84188L5.43521 7.49991L8.86462 11.1579C9.05348 11.3594 9.04327 11.6758 8.84182 11.8647C8.64036 12.0535 8.32394 12.0433 8.13508 11.8419L4.38508 7.84188C4.20477 7.64955 4.20477 7.35027 4.38508 7.15794L8.13508 3.15794C8.32394 2.95648 8.64036 2.94628 8.84182 3.13514Z" fill="currentColor" fillRule="evenodd" clipRule="evenodd"></path></svg>
                     </button>
                     <button
                       disabled={navigationContext.currentIndex === navigationContext.clusterSightings.length - 1}
                       onClick={(e) => {
                         e.stopPropagation();
                         selectSighting(navigationContext.clusterSightings[navigationContext.currentIndex + 1], undefined, { ...navigationContext, currentIndex: navigationContext.currentIndex + 1 });
                       }}
                       className="hover:bg-white/20 p-1 rounded disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
                     >
                       <svg width="14" height="14" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M6.1584 3.13508C6.35985 2.94621 6.67627 2.95642 6.86514 3.15788L10.6151 7.15788C10.7954 7.3502 10.7954 7.64949 10.6151 7.84182L6.86514 11.8418C6.67627 12.0433 6.35985 12.0535 6.1584 11.8646C5.95694 11.6757 5.94673 11.3593 6.1356 11.1579L9.565 7.49985L6.1356 3.84182C5.94673 3.64036 5.95694 3.32394 6.1584 3.13508Z" fill="currentColor" fillRule="evenodd" clipRule="evenodd"></path></svg>
                     </button>
                   </div>
                </div>
              )}
            </div>

            {/* Close button */}
            <button
              onClick={onClose}
              title="Close modal"
              className="absolute top-4 right-4 h-8 w-8 rounded-full bg-black/50 hover:bg-black/70 text-white flex items-center justify-center transition-colors backdrop-blur-sm"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Needs Review CTA */}
            {needsReview && (
              <button
                onClick={() => { onClose(); router.push('/review'); }}
                className="absolute bottom-4 right-4 flex items-center gap-2 px-4 py-2 bg-warning text-white rounded-lg text-sm font-medium shadow-lg hover:bg-warning/90 transition-colors"
              >
                <ExternalLink className="h-4 w-4" /> Review This Image
              </button>
            )}

            {/* Rescan ML CTA */}
            {sighting?.status === 'failed' && canVerify && (
              <button
                onClick={handleRescan}
                disabled={rescanning}
                className="absolute bottom-4 right-4 flex items-center gap-2 px-4 py-2 bg-error text-white rounded-lg text-sm font-medium shadow-lg hover:bg-error/90 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${rescanning ? 'animate-spin' : ''}`} /> 
                {rescanning ? 'Requeuing...' : 'Retry ML Scan'}
              </button>
            )}
          </div>

          {/* ── Details Panel ── */}
          <div className="w-80 shrink-0 flex flex-col bg-surface border-l border-border-subtle min-h-0">
            {/* Header */}
            <div className="p-4 border-b border-border-subtle">
              <h2 className="font-heading font-semibold text-sm truncate mb-1" title={filename}>{filename}</h2>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Calendar className="h-3 w-3" />
                {new Date(sighting.created_at).toLocaleString()}
              </div>
              {aiSpecies && (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-sm font-medium text-accent-forest capitalize">{aiSpecies}</span>
                  {confidence && (
                    <span className="text-xs font-mono bg-accent-forest/10 text-accent-forest px-1.5 py-0.5 rounded">
                      {confidence}%
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Tabs */}
            <div className="flex border-b border-border-subtle shrink-0">
              {([
                { key: 'ai', label: 'AI', icon: BarChart2 },
                { key: 'comments', label: 'Chat', icon: MessageSquare },
                { key: 'notes', label: 'Notes', icon: FileText },
                { key: 'location', label: 'Location', icon: MapPin },
                { key: 'tags', label: 'Tags', icon: Tag },
              ] as const).map(({ key, label, icon: Icon }) => (
                <button
                  key={key}
                  onClick={() => setActiveTab(key)}
                  className={`flex-1 flex items-center justify-center gap-1 py-2.5 text-[10px] uppercase tracking-wider font-semibold transition-colors border-b-2 ${
                    activeTab === key 
                      ? 'border-accent-forest text-accent-forest' 
                      : 'border-transparent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Icon className="h-3 w-3 mb-px" />
                  {label}
                </button>
              ))}
            </div>

            {/* Tab content */}
            <ScrollArea className="flex-1 min-h-0">
              <div className="p-4 space-y-4">

                {/* AI Classification Tab */}
                {activeTab === 'ai' && (
                  <div className="space-y-4">
                    {aiSpecies ? (
                      <>
                        <div>
                          <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-3">Top Classification</p>
                          <div className="p-3 bg-accent-forest/5 border border-accent-forest/20 rounded-lg">
                            <div className="flex items-center justify-between mb-2">
                              <span className="font-semibold text-sm capitalize text-accent-forest">{sighting.status === 'verified' && metadata.verified_species ? metadata.verified_species : aiSpecies}</span>
                              <span className="text-xs font-mono bg-accent-forest/15 text-accent-forest px-2 py-0.5 rounded-full">
                                {confidence}%
                              </span>
                            </div>
                            {/* Confidence bar */}
                            <div className="w-full bg-surface-sunken rounded-full h-1.5 overflow-hidden">
                              <div 
                                className="h-1.5 bg-accent-forest rounded-full transition-all"
                                style={{ width: `${cls.confidence ? cls.confidence * 100 : 0}%` }}
                              />
                            </div>
                          </div>

                          {canVerify && (
                            <div className="mt-4 pt-4 border-t border-border-subtle">
                              <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-2">Manual Correction</p>
                              <div className="flex gap-2">
                                <Input
                                  placeholder="Correct species..."
                                  value={correction}
                                  onChange={e => setCorrection(e.target.value)}
                                  className="h-8 text-xs"
                                />
                                <Button 
                                  size="sm" 
                                  onClick={() => handleCorrect(correction)}
                                  disabled={!correction.trim() || correcting}
                                  className="bg-accent-forest hover:bg-accent-forest/90 text-white"
                                >
                                  {correcting ? 'Saving...' : 'Confirm'}
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>

                        {top5.length > 1 && (
                          <div>
                            <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-3">All Predictions</p>
                            <div className="space-y-2">
                              {top5.map((item, i) => (
                                <div key={i} className="space-y-1">
                                  <div className="flex justify-between items-center">
                                    <span className="text-xs capitalize">{item.label}</span>
                                    <span className="text-xs font-mono text-muted-foreground">{(item.confidence * 100).toFixed(1)}%</span>
                                  </div>
                                  <div className="w-full bg-surface-sunken rounded-full h-1 overflow-hidden">
                                    <div 
                                      className={`h-1 rounded-full ${i === 0 ? 'bg-accent-forest' : 'bg-border-subtle'}`}
                                      style={{ width: `${item.confidence * 100}%` }}
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {detection.animal_detected && (
                          <div>
                            <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-2">Detection</p>
                            <div className="text-xs text-muted-foreground space-y-1">
                              <div className="flex justify-between">
                                <span>Animal Detected</span>
                                <span className="text-success font-medium">Yes</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Detection Confidence</span>
                                <span className="font-mono">{detection.max_confidence ? (detection.max_confidence * 100).toFixed(1) : 0}%</span>
                              </div>
                              <div className="flex justify-between">
                                <span>Bounding Boxes</span>
                                <span className="font-mono">{detection.boxes?.length || 0}</span>
                              </div>
                            </div>

                            {/* Detected Bounding Boxes Breakdown */}
                            {detection.boxes && detection.boxes.length > 0 && (
                              <div className="mt-3 pt-3 border-t border-border-subtle/50 space-y-1.5">
                                <p className="text-[11px] font-semibold text-muted-foreground">Detected Objects:</p>
                                {detection.boxes.map((b, idx) => (
                                  <div key={idx} className="flex items-center justify-between p-2 rounded bg-surface-sunken border border-border-subtle text-xs">
                                    <div className="flex items-center gap-1.5">
                                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                                      <span className="font-medium text-foreground capitalize">{aiSpecies || 'Animal'} #{idx + 1}</span>
                                    </div>
                                    <span className="font-mono text-emerald-400 font-semibold">{(b.confidence * 100).toFixed(1)}%</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {canVerify && (
                          <div className="pt-4 border-t border-border-subtle">
                            <Button 
                              variant="outline" 
                              onClick={handleRescan}
                              disabled={rescanning}
                              className="w-full bg-surface-sunken hover:bg-surface border-border-subtle"
                            >
                              <RefreshCw className={`w-4 h-4 mr-2 ${rescanning ? 'animate-spin' : ''}`} />
                              {rescanning ? 'Re-running Detection...' : 'Re-run AI Detection'}
                            </Button>
                            <p className="text-xs text-muted-foreground text-center mt-2">
                              Force the AI model to re-analyze this image
                            </p>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-center py-8 text-muted-foreground">
                        <BarChart2 className="h-8 w-8 mx-auto mb-2 opacity-30" />
                        <p className="text-sm">No AI classification available</p>
                        <p className="text-xs mt-1">
                          {sighting.status === 'empty' ? 'No animal detected in this frame' : 'Still processing or classification failed'}
                        </p>
                      </div>
                    )}

                    {/* Metadata */}
                    <div>
                      <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider mb-2">Metadata</p>
                      <div className="space-y-1 text-xs text-muted-foreground">
                        <div className="flex items-center gap-1.5">
                          <Hash className="h-3 w-3 shrink-0" />
                          <span className="font-mono truncate text-[10px]">{sighting.id}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* Comments / Discussion Tab */}
                {activeTab === 'comments' && (
                  <div className="space-y-3">
                    <SightingComments projectId={projectId} sightingId={sighting.id} />
                  </div>
                )}

                {/* Notes Tab */}
                {activeTab === 'notes' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Field Notes</p>
                      {!isEditing && canEdit && (
                        <Button variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={() => setIsEditing(true)}>
                          <Edit3 className="h-3 w-3 mr-1" /> Edit
                        </Button>
                      )}
                    </div>
                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          className="w-full min-h-30 p-3 text-sm rounded-lg border border-input bg-surface-sunken resize-none focus:outline-none focus:ring-1 focus:ring-accent-forest"
                          value={notes}
                          onChange={e => setNotes(e.target.value)}
                          placeholder="Add observational notes..."
                          autoFocus
                        />
                        <div className="flex gap-2">
                          <Button size="sm" onClick={handleSave} disabled={saving} className="h-7 text-xs bg-accent-forest text-white hover:opacity-90">
                            <Check className="h-3 w-3 mr-1" /> {saving ? 'Saving...' : 'Save'}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => { setIsEditing(false); setNotes(sighting.notes || ''); }} className="h-7 text-xs">
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="min-h-20 p-3 rounded-lg bg-surface-sunken border border-border-subtle">
                        {notes ? (
                          <p className="text-sm whitespace-pre-wrap leading-relaxed">{notes}</p>
                        ) : (
                          <p className="text-sm text-muted-foreground italic">No notes added. {canEdit && 'Click Edit to add observations.'}</p>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Location Tab */}
                {activeTab === 'location' && (
                  <div className="space-y-4">
                    <div className="flex items-center justify-between mb-2">
                      <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Location & Camera</p>
                      {!isEditingLocation && canEditLocation && (
                        <Button variant="ghost" size="sm" className="h-6 text-xs px-2" onClick={startEditingLocation}>
                          <Edit3 className="h-3 w-3 mr-1" /> Edit
                        </Button>
                      )}
                    </div>
                    
                    {isEditingLocation ? (
                      <div className="space-y-4 p-3 bg-surface-sunken border border-border-subtle rounded-lg">
                        <div className="space-y-2">
                          <Label className="text-[10px] uppercase text-muted-foreground font-semibold">Location Source</Label>
                          <div className="flex gap-1.5 flex-wrap">
                            {(["none", "camera", "manual"] as ('none'|'camera'|'manual')[]).map(mode => (
                              <button
                                key={mode}
                                type="button"
                                onClick={() => setLocationMode(mode)}
                                className={`px-2 py-1 rounded text-xs border transition-colors ${
                                  locationMode === mode
                                    ? mode === 'camera'
                                      ? 'bg-accent-forest/10 border-accent-forest text-accent-forest font-medium'
                                      : mode === 'manual'
                                      ? 'bg-accent-sky/10 border-accent-sky text-accent-sky font-medium'
                                      : 'bg-white border-border-subtle text-foreground font-medium shadow-sm'
                                    : 'bg-transparent border-transparent text-muted-foreground hover:bg-black/5'
                                }`}
                              >
                                {mode === 'none' && 'None'}
                                {mode === 'camera' && 'Linked to Camera'}
                                {mode === 'manual' && 'Manual Override'}
                              </button>
                            ))}
                          </div>
                        </div>

                        {locationMode === 'camera' && (
                          <div className="space-y-1.5">
                            <Label className="text-xs">Select Camera</Label>
                            <Select value={selectedCameraId} onValueChange={(val) => setSelectedCameraId(val ?? 'none')}>
                              <SelectTrigger className="h-8 text-xs">
                                <SelectValue placeholder="Select a camera…" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">No camera</SelectItem>
                                {cameras.map(c => (
                                  <SelectItem key={c.id} value={c.id}>
                                    {c.name}{c.is_demo ? ' (Demo)' : ''}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        )}

                        {locationMode === 'manual' && (
                          <div className="space-y-1.5">
                            <Label className="text-xs text-accent-sky">Set Manual Coordinates</Label>
                            <LocationPicker
                              value={manualLocation}
                              onChange={setManualLocation}
                              onClear={() => setManualLocation(null)}
                              height="180px"
                            />
                            {sighting.camera_id && (
                              <p className="text-[10px] text-muted-foreground mt-1 leading-tight">
                                This sighting is linked to camera <span className="font-semibold">{sighting.cameras?.name || 'Unknown'}</span>. 
                                Manual override will take precedence for map display.
                              </p>
                            )}
                          </div>
                        )}

                        <div className="flex gap-2 pt-2 border-t border-border-subtle">
                          <Button size="sm" onClick={handleSaveLocation} disabled={savingLocation} className="flex-1 h-7 text-xs bg-accent-forest text-white hover:opacity-90">
                            <Check className="h-3 w-3 mr-1" /> {savingLocation ? 'Saving...' : 'Save Changes'}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setIsEditingLocation(false)} className="h-7 text-xs">
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {/* Status Display */}
                        <div className="p-3 bg-surface-sunken border border-border-subtle rounded-lg flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            {sighting.location_source === 'manual' ? (
                              <MapPin className="h-4 w-4 text-accent-sky" />
                            ) : sighting.location_source === 'camera' ? (
                              <CameraIcon className="h-4 w-4 text-accent-forest" />
                            ) : (
                              <MapPin className="h-4 w-4 text-muted-foreground opacity-50" />
                            )}
                            <div>
                              <p className="text-xs font-semibold text-foreground">
                                {sighting.location_source === 'manual' ? 'Manual Location' 
                                 : sighting.location_source === 'camera' ? 'Inherited from Camera' 
                                 : 'No Location Set'}
                              </p>
                              {sighting.camera_id && (
                                <p className="text-[10px] text-muted-foreground mt-0.5">
                                  Linked: {sighting.cameras?.name || 'Unknown Camera'}
                                  {sighting.cameras?.is_demo && <span className="ml-1 text-accent-amber border border-accent-amber/30 px-1 rounded-sm">Demo</span>}
                                </p>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Coordinates Display */}
                        {sighting.location?.coordinates && (
                          <div className="space-y-1">
                            <Label className="text-[10px] uppercase text-muted-foreground font-semibold tracking-wider">Coordinates (Lng, Lat)</Label>
                            <div className="font-mono text-sm bg-black/5 dark:bg-white/5 px-2 py-1.5 rounded-md border border-border-subtle break-all">
                              {sighting.location.coordinates[0].toFixed(6)}, {sighting.location.coordinates[1].toFixed(6)}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Tags Tab */}
                {activeTab === 'tags' && (
                  <div className="space-y-3">
                    <p className="text-xs font-semibold uppercase text-muted-foreground tracking-wider">Applied Tags</p>
                    
                    {sightingTags.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {sightingTags.map(tagId => {
                          const tag = projectTags.find(t => t.id === tagId);
                          if (!tag) return null;
                          return (
                            <div key={tagId} className="flex items-center gap-1 bg-accent-forest/10 text-accent-forest border border-accent-forest/20 rounded-full px-2.5 py-1 text-xs">
                              <span>{tag.name}</span>
                              {canEdit && (
                                <button
                                  onClick={() => handleRemoveTag(tagId)}
                                  disabled={tagLoading === tagId}
                                  title="Remove tag"
                                  className="ml-0.5 text-accent-forest/60 hover:text-error transition-colors"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground italic">No tags applied yet.</p>
                    )}

                    {/* Add tag */}
                    {canEdit && (
                      <div className="pt-2 border-t border-border-subtle mt-2">
                        {availableTags.length > 0 ? (
                          <div className="flex gap-2 items-center">
                            <select 
                              className="flex-1 h-9 rounded-md border border-border-subtle bg-surface-sunken px-3 py-1 text-sm focus:outline-none focus:ring-1 focus:ring-accent-forest"
                              onChange={(e) => {
                                if (e.target.value) {
                                  handleAddTag(e.target.value);
                                  e.target.value = ''; // reset
                                }
                              }}
                              disabled={addingTag}
                            >
                              <option value="">Add a tag...</option>
                              {availableTags.map(pt => (
                                <option key={pt.id} value={pt.id}>{pt.name}</option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <p className="text-xs text-muted-foreground italic">
                            {projectTags.length === 0 
                              ? "No tags exist in this project yet. Go to the Tags page to create some!" 
                              : "All available tags are already applied."}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </ScrollArea>

            {/* Footer Actions */}
            <div className="p-4 border-t border-border-subtle space-y-2">
              
              {needsReview && canVerify && (
                <Button
                  className="w-full bg-warning text-white hover:bg-warning/90 h-9 text-sm"
                  onClick={() => { onClose(); router.push('/review'); }}
                >
                  <ExternalLink className="h-4 w-4 mr-2" /> Review This Sighting
                </Button>
              )}

              {!showDeleteConfirm ? (
                <div className="flex gap-2">
                  {canDelete && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 h-8 text-xs border-error/30 text-error hover:bg-error/5"
                      onClick={() => setShowDeleteConfirm(true)}
                    >
                      <Trash2 className="h-3.5 w-3.5 mr-1" /> Delete
                    </Button>
                  )}
                  <Button variant="outline" size="sm" className="flex-1 h-8 text-xs" onClick={onClose}>
                    Close
                  </Button>
                </div>
              ) : (
                <div className="space-y-2 mt-2">
                  <div className="flex items-center gap-2 p-2 bg-error/5 border border-error/20 rounded-lg">
                    <AlertTriangle className="h-4 w-4 text-error shrink-0" />
                    <p className="text-xs text-muted-foreground">This will delete the image from S3. Are you sure?</p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="destructive"
                      size="sm"
                      className="flex-1 h-8 text-xs"
                      onClick={handleDelete}
                      disabled={deleting}
                    >
                      {deleting ? 'Deleting...' : 'Yes, Delete'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 h-8 text-xs"
                      onClick={() => setShowDeleteConfirm(false)}
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
