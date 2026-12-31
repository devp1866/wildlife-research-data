"use client";

import { useState, useEffect, useCallback, useRef, memo } from "react";
import { 
  Folder, FolderOpen, Tag, Image as ImageIcon, UploadCloud, 
  MoreHorizontal, Edit, Trash, FolderPlus, ChevronRight, ChevronDown,
  CheckSquare, Move, X, AlertTriangle, ExternalLink, Settings,
  Filter, ArrowDownAZ, MapPin, Camera as CameraIcon, Sparkles, Download, Layers
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { 
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator,
  DropdownMenuTrigger, DropdownMenuLabel
} from "@/components/ui/dropdown-menu";
import { 
  fetchFolders, fetchFolderCounts, fetchTags, fetchSightings, createManualSighting, createFolder, 
  updateFolder, deleteFolder, updateSighting, deleteSighting, bulkMoveSightings, bulkTagSightings,
  exportSightings, recomputeProjectSequences, clearProjectSequences, fetchCameras, Camera,
  fetchMapSightingDetail
} from "../../../lib/api";
import { UploadDialog } from "../../../components/upload-dialog";
import { useSightingSelection } from "@/contexts/SightingSelectionContext";
import { ProjectSettingsPanel } from "../../../components/project-settings-panel";
import { LazyImage } from "../../../components/lazy-image";
import { useProject } from "../../../contexts/ProjectContext";
import { useRouter } from "next/navigation";
import { useVirtualizer } from "@tanstack/react-virtual";
import { toast } from 'sonner';
import { IUCNBadge, HumanActivityBadge } from "@/components/ui/iucn-badge";
import { triageHumanActivity } from "../../../lib/api";
import { Users, ShieldAlert, Thermometer } from "lucide-react";
import { subscribeProjectEvents } from "@/lib/project-events";
import { getQueryCache, setQueryCache, invalidateQueryCache } from "@/lib/query-cache";

interface FolderItem {
  id: string;
  name: string;
  parent_folder_id?: string | null;
  children?: FolderItem[];
  version?: number;
}

// Exclude document-specific export folders from the camera trap Explorer
const isSightingFolder = (f: FolderItem): boolean => {
  const lower = (f.name || '').trim().toLowerCase();
  return lower !== 'export' && lower !== 'exports';
};

const filterSightingFolderTree = (nodes: FolderItem[]): FolderItem[] => {
  return (nodes || [])
    .filter(isSightingFolder)
    .map(node => ({
      ...node,
      children: node.children ? filterSightingFolderTree(node.children) : []
    }));
};

interface SightingItem {
  id: string;
  created_at: string;
  timestamp?: string | null;
  status: string;
  mediaUrl?: string | null;
  thumbnailUrl?: string | null;
  version?: number;
  s3_object_key?: string;
  species?: {
    common_name?: string;
    scientific_name?: string;
    conservation_status?: string | null;
  } | null;
  is_obfuscated?: boolean;
  metadata?: {
    original_filename?: string;
    verified_species?: string;
    classification?: {
      species?: string;
      confidence?: number;
      top5?: Array<{ label: string; confidence: number }>;
    };
    detection?: {
      animal_detected?: boolean;
      max_confidence?: number;
      boxes?: Array<{ x1: number; y1: number; x2: number; y2: number; confidence: number; category?: string }>;
    };
    human_activity?: {
      detected?: boolean;
      type?: 'person' | 'vehicle' | 'both';
      person_count?: number;
      vehicle_count?: number;
      max_confidence?: number;
      triage_status?: 'routine_staff' | 'unverified' | 'flagged' | 'dismissed';
      triaged_at?: string;
    };
    exif?: {
      make?: string;
      model?: string;
      lens?: string;
      iso?: number;
      f_number?: number;
      exposure_time?: number;
      flash?: string | number | boolean;
      temperature_c?: number;
      moon_phase?: string;
      captured_at?: string;
    };
    sequence?: {
      sequence_id?: string;
      sequence_index?: number;
      sequence_total?: number;
      is_independent?: boolean;
      time_gap_seconds?: number | null;
      evaluated_at?: string;
    };
  };
}

interface TagItem {
  id: string;
  name: string;
  type?: string;
}


// ── Memoized Sighting Card ────────────────────────────────────────────────────
// Wrapped in React.memo so it only re-renders when its own props change.
// This prevents all visible cards from re-rendering when filters/sort change.
const SightingCard = memo(function SightingCard({
  s, isSelected, isSelectionMode, projectId, sightings, onSelect, onToggleSelection, onDragStart, onGoToReview
}: {
  s: SightingItem;
  isSelected: boolean;
  isSelectionMode: boolean;
  projectId: string | null;
  sightings: SightingItem[];
  onSelect: (id: string, data: Record<string, unknown>, ctx: { clusterSightings: string[]; currentIndex: number }) => void;
  onToggleSelection: (id: string) => void;
  onDragStart: (e: React.DragEvent, id: string) => void;
  onGoToReview: () => void;
}) {
  const metadata = s.metadata || {};
  const cls = metadata.classification;
  const verifiedSpecies = metadata.verified_species;
  const displaySpecies = verifiedSpecies || s.species?.common_name || s.species?.scientific_name || cls?.species;
  const title = metadata.original_filename || displaySpecies || s.id.slice(0, 8);
  const needsReview = s.status === 'needs_review';

  return (
    <div
      key={s.id}
      role="button"
      tabIndex={0}
      aria-label={`${title}${displaySpecies ? `, ${displaySpecies}` : ''}`}
      draggable={!isSelectionMode}
      onDragStart={(e) => onDragStart(e, s.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (isSelectionMode) {
            onToggleSelection(s.id);
          } else {
            const index = sightings.findIndex(x => x.id === s.id);
            onSelect(s.id, s as unknown as Record<string, unknown>, {
              clusterSightings: sightings.map(x => x.id),
              currentIndex: index !== -1 ? index : 0,
            });
          }
        }
      }}
      onClick={() => {
        if (isSelectionMode) {
          onToggleSelection(s.id);
        } else {
          const index = sightings.findIndex(x => x.id === s.id);
          onSelect(s.id, s as unknown as Record<string, unknown>, {
            clusterSightings: sightings.map(x => x.id),
            currentIndex: index !== -1 ? index : 0,
          });
        }
      }}
      className={`border rounded-md overflow-hidden transition-shadow cursor-pointer group relative bg-surface outline-none focus-visible:ring-2 focus-visible:ring-accent-forest
        ${isSelected ? 'border-accent-forest ring-2 ring-accent-forest/30 shadow-md' : 'border-border-subtle hover:border-accent-forest/50 hover:shadow-sm'}
      `}
    >
      {isSelectionMode && (
        <div className="absolute top-2 left-2 z-10">
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onToggleSelection(s.id)}
            className=" data-[state=checked]:border-accent-forest data-[state=unchecked]:bg-surface/80 backdrop-blur-sm"
          />
        </div>
      )}
      <div className="aspect-4/3 relative isolate overflow-hidden bg-surface-sunken">
        <LazyImage projectId={projectId ?? ''} sighting={s} />
        {s.metadata?.sequence && (
          <div 
            title={`Burst Sequence ${s.metadata.sequence.sequence_id?.slice(0, 8)} | Shot ${s.metadata.sequence.sequence_index}/${s.metadata.sequence.sequence_total}${s.metadata.sequence.is_independent ? ' (Independent Biological Encounter)' : ' (Burst Sub-event)'}`}
            className={`absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono rounded-full backdrop-blur-md shadow-xs border ${
              s.metadata.sequence.is_independent 
                ? 'bg-amber-950/85 text-amber-300 border-amber-500/40 font-semibold' 
                : 'bg-black/70 text-white/90 border-white/20'
            }`}
          >
            <CameraIcon className="w-2.5 h-2.5 text-accent-forest" />
            <span>#{s.metadata.sequence.sequence_index}/{s.metadata.sequence.sequence_total}</span>
            {s.metadata.sequence.is_independent && <Sparkles className="w-2.5 h-2.5 text-amber-400" />}
          </div>
        )}
        {needsReview && !isSelectionMode && (
          <button
            type="button"
            className="absolute bottom-2 right-2 z-20 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 transition-opacity bg-accent-amber-text hover:bg-accent-amber-text/90 text-white text-[10px] font-medium px-2 py-0.5 rounded-sm flex items-center gap-1 shadow-xs"
            onClick={(e) => { e.stopPropagation(); onGoToReview(); }}
          >
            <ExternalLink className="h-3 w-3" /> Review
          </button>
        )}
      </div>
      <div className="p-3 h-28 flex flex-col justify-between overflow-hidden">
        <div>
          <div className="flex items-start justify-between gap-2 mb-1">
            <h3 className="font-heading font-medium truncate text-sm flex-1" title={title}>{title}</h3>
            {cls?.confidence && (
              <span className="font-mono text-[10px] text-muted-foreground bg-surface-sunken px-1.5 py-0.5 rounded shrink-0">
                {(cls.confidence * 100).toFixed(0)}%
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 mb-1 overflow-hidden">
            {displaySpecies && (
              <p className="text-xs text-accent-forest font-medium capitalize truncate" title={displaySpecies}>
                {displaySpecies}
              </p>
            )}
            <IUCNBadge status={s.species?.conservation_status} />
            {s.is_obfuscated && (
              <span title="Coordinates protected for endangered species" className="text-amber-500 shrink-0">
                <ShieldAlert className="w-3 h-3" />
              </span>
            )}
          </div>
          <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono">
            <span>
              {(() => { const ts = s.timestamp || s.created_at; return ts ? `${new Date(ts).toLocaleDateString()} ${new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '—'; })()}
            </span>
            {s.metadata?.exif?.temperature_c !== undefined && (
              <span className="flex items-center gap-0.5 text-muted-foreground bg-surface-sunken px-1 rounded">
                <Thermometer className="w-2.5 h-2.5 text-accent-amber" />
                {s.metadata.exif.temperature_c}°C
              </span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 mt-auto overflow-hidden">
          <HumanActivityBadge activity={s.metadata?.human_activity} />
          {s.status === 'needs_review' && <Badge className="bg-accent-amber-text text-white border-none shadow-xs text-[10px] px-1.5 py-0 shrink-0">Needs Review</Badge>}
          {s.status === 'auto_tagged' && <Badge className="bg-accent-forest text-white border-none shadow-xs text-[10px] px-1.5 py-0 shrink-0">Auto Tagged</Badge>}
          {s.status === 'verified' && <Badge className="bg-success text-white border-none shadow-xs text-[10px] px-1.5 py-0 shrink-0">Verified</Badge>}
          {(s.status === 'unprocessed' || s.status === 'processing') && <Badge className="bg-surface-sunken text-muted-foreground border-border-subtle text-[10px] px-1.5 py-0 shrink-0">Processing...</Badge>}
        </div>
      </div>
    </div>
  );
});
// ─────────────────────────────────────────────────────────────────────────────

// Folder tree node
function FolderNode({ 
  folder, activeFolder, expandedFolders, onSelect, onToggleExpand, onCreateSubfolder,
  onRename, onDelete, onDragOver, onDrop, isDragOver, folderCounts, canManageFolders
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
  folderCounts: Record<string, { total: number, needs_review: number, verified: number }>;
  canManageFolders?: boolean;
}) {
  const isActive = activeFolder === folder.id;
  const isExpanded = expandedFolders.has(folder.id);
  const hasChildren = folder.children && folder.children.length > 0;
  const count = folderCounts[folder.id]?.total ?? 0;

  return (
    <div className="select-none">
      <div
        className={`flex items-center w-full rounded-md transition-colors group ${
          isDragOver ? 'bg-accent-forest/10 ring-1 ring-accent-forest/30' : ''
        }`}
        onDragOver={(e) => canManageFolders && onDragOver(e, folder.id)}
        onDrop={(e) => canManageFolders && onDrop(e, folder.id)}
      >
        {/* Expand/collapse toggle */}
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

        {/* Folder button */}
        <button
          type="button"
          className={`flex-1 flex items-center gap-2 py-1.5 px-2 rounded-md transition-colors text-left min-w-0 ${
            isActive ? 'bg-accent-forest text-white font-medium shadow-xs' : 'hover:bg-surface-sunken text-foreground'
          }`}
          onClick={() => onSelect(folder.id)}
        >
          {isExpanded || isActive ? (
            <FolderOpen className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-accent-forest'}`} />
          ) : (
            <Folder className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : 'text-accent-amber-text'}`} />
          )}
          <span className="text-sm truncate font-medium flex-1">{folder.name}</span>
          {count > 0 && (
            <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-sm ${
              isActive ? 'bg-white/20 text-white' : 'text-muted-foreground bg-surface-sunken'
            }`}>
              {count}
            </span>
          )}
        </button>

        {/* Context menu */}
        {canManageFolders && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={`Options for ${folder.name}`}
              className={`inline-flex shrink-0 items-center justify-center rounded-md text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent-forest h-7 w-7 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity ${
                isActive ? 'text-white hover:bg-accent-forest/80' : 'text-muted-foreground hover:bg-surface-sunken'
              } mr-1`}
            >
              <MoreHorizontal className="h-4 w-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-surface border-border-subtle">
              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onCreateSubfolder(folder.id); }} className="cursor-pointer">
                <FolderPlus className="h-4 w-4 mr-2" /> New Subfolder
              </DropdownMenuItem>
              <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onRename(folder); }} className="cursor-pointer">
                <Edit className="h-4 w-4 mr-2" /> Rename
              </DropdownMenuItem>
              <DropdownMenuSeparator className="bg-border-subtle" />
              <DropdownMenuItem className="cursor-pointer text-accent-rust focus:text-accent-rust focus:bg-accent-rust/10" onClick={(e) => { e.stopPropagation(); onDelete(folder.id, folder.name); }}>
                <Trash className="h-4 w-4 mr-2" /> Delete Folder
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Children */}
      {hasChildren && isExpanded && (
        <div className="ml-4 pl-2 border-l border-border-subtle mt-1 space-y-1">
          {folder.children?.map((child: FolderItem) => (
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
              folderCounts={folderCounts}
              canManageFolders={canManageFolders}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export default function ExplorerPage() {
  const router = useRouter();
  const { activeProjectId: projectId, hasPermission } = useProject();
  
  const canManageFolders = hasPermission('folders.manage');
  const canUpload = hasPermission('sightings.upload');
  
  const [folders, setFolders] = useState<FolderItem[]>([]);
  const [flatFolders, setFlatFolders] = useState<FolderItem[]>([]);
  const [activeFolder, setActiveFolder] = useState<string | null>(null);
  const [tags, setTags] = useState<TagItem[]>([]);
  const [activeTags, setActiveTags] = useState<string[]>([]);
  const [activeStatus, setActiveStatus] = useState<string>('all');
  const [activeCamera, setActiveCamera] = useState<string>('all');
  const [activeLocationStatus, setActiveLocationStatus] = useState<string>('all');
  const [activeConfidence, setActiveConfidence] = useState<string>('all');
  const [activeSort, setActiveSort] = useState<string>('date_desc');
  const [leftRailTab, setLeftRailTab] = useState<'folders' | 'settings'>('folders');
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [isBatchDeleteOpen, setIsBatchDeleteOpen] = useState(false);
  const [sightings, setSightings] = useState<SightingItem[]>(() => {
    if (projectId) return getQueryCache<SightingItem[]>(`sightings:${projectId}:root`) || [];
    return [];
  });
  const [cameras, setCameras] = useState<Camera[]>(() => {
    if (projectId) return getQueryCache<Camera[]>(`cameras:${projectId}`) || [];
    return [];
  });
  const [loading, setLoading] = useState(() => {
    if (projectId && getQueryCache(`sightings:${projectId}:root`)) return false;
    return true;
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [sightingsOffset, setSightingsOffset] = useState(0);
  const PAGE_SIZE = 100;
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [dragOverFolder, setDragOverFolder] = useState<string | null>(null);
  const [folderCounts, setFolderCounts] = useState<Record<string, { total: number, needs_review: number, verified: number }>>({});
  const initialLoadDone = useRef(false);

  // Bulk Tagging State
  const [isBulkTagOpen, setIsBulkTagOpen] = useState(false);
  const [selectedBulkTagIds, setSelectedBulkTagIds] = useState<string[]>([]);
  const [isBulkTagging, setIsBulkTagging] = useState(false);

  // Selection
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedSightings, setSelectedSightings] = useState<string[]>([]);
  
  // Modals
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [newSightingNotes, setNewSightingNotes] = useState("");
  const [isCreateFolderOpen, setIsCreateFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [parentFolderId, setParentFolderId] = useState<string | null>(null);
  const [folderToEdit, setFolderToEdit] = useState<{id: string, name: string, version?: number} | null>(null);
  const { selectSighting } = useSightingSelection();

  // Delete folder caution dialog
  const [deleteFolderDialog, setDeleteFolderDialog] = useState<{id: string, name: string} | null>(null);
  const [isDeletingFolder, setIsDeletingFolder] = useState(false);

  // Virtualization & Responsive Layout
  const scrollElementRef = useRef<HTMLDivElement>(null);
  const gridContainerRef = useRef<HTMLDivElement>(null);
  const [gridCols, setGridCols] = useState(4); // Default to 4 columns for desktop

  useEffect(() => {
    const el = scrollElementRef.current;
    if (!el) return;

    const updateCols = (width: number) => {
      // 40px accounts for container padding (p-5 = 20px on each side)
      const contentWidth = width > 40 ? width - 40 : width;
      let cols = 4;
      if (contentWidth >= 800) cols = 4;
      else if (contentWidth >= 580) cols = 3;
      else if (contentWidth >= 380) cols = 2;
      else cols = 1;

      setGridCols(prev => (prev !== cols ? cols : prev));
    };

    updateCols(el.clientWidth);

    const resizeObserver = new ResizeObserver(entries => {
      if (!entries[0]) return;
      updateCols(entries[0].contentRect.width);
    });
    resizeObserver.observe(el);
    return () => resizeObserver.disconnect();
  }, []);

  const rowCount = Math.ceil(sightings.length / gridCols);
  
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollElementRef.current,
    estimateSize: () => {
      const containerWidth = scrollElementRef.current 
        ? Math.max(scrollElementRef.current.clientWidth - 40, 320)
        : 1000;
      const gap = 16; // gap-4 is 16px
      const totalGap = gap * (gridCols - 1);
      const exactColWidth = (containerWidth - totalGap) / gridCols;
      // image height (aspect 4/3) + 112px fixed content box + 2px border + 16px padding bottom (pb-4)
      return (exactColWidth * 0.75) + 130; 
    },
    overscan: 8,
  });

  useEffect(() => {
    rowVirtualizer.measure();
  }, [gridCols, rowVirtualizer]);

  const refreshFolders = useCallback(async () => {
    if (!projectId) return;
    const [res, countsRes] = await Promise.all([
      fetchFolders(projectId),
      fetchFolderCounts(projectId).catch(() => ({ data: {} }))
    ]);
    const filteredFolders = filterSightingFolderTree(res.data);
    const filteredFlat = (res.flatList || res.data).filter(isSightingFolder);
    setFolders(filteredFolders);
    setFlatFolders(filteredFlat);
    if (countsRes.data) setFolderCounts(countsRes.data);
  }, [projectId]);

  const refreshSightings = useCallback(() => {
    if (!projectId) return;
    const camId = activeCamera === 'all' ? undefined : activeCamera;
    const locStatus = activeLocationStatus === 'all' ? undefined : activeLocationStatus;
    const minConf = activeConfidence === 'all' ? undefined : parseFloat(activeConfidence);
    const isRoot = !activeFolder && activeStatus === 'all' && activeSort === 'date_desc' && activeCamera === 'all' && activeLocationStatus === 'all' && activeConfidence === 'all';
    const cacheKey = `sightings:${projectId}:${activeFolder || 'root'}:${activeStatus}:${activeSort}:${activeCamera}:${activeLocationStatus}:${activeConfidence}`;

    setSightingsOffset(0);
    const cached = getQueryCache<SightingItem[]>(cacheKey) || (isRoot ? getQueryCache<SightingItem[]>(`sightings:${projectId}:root`) : undefined);
    if (cached && cached.length > 0) {
      setSightings(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }

    fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined, activeStatus, activeSort, camId, locStatus, PAGE_SIZE, 0, minConf)
      .then(res => {
        const seen = new Set<string>();
        const uniqueSightings: SightingItem[] = (res.data as SightingItem[]).filter(item => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        });
        setSightings(uniqueSightings);
        setQueryCache(cacheKey, uniqueSightings);
        if (isRoot) {
          setQueryCache(`sightings:${projectId}:root`, uniqueSightings);
        }
        setHasMore(res.pagination?.hasMore ?? false);
        setSightingsOffset(uniqueSightings.length);
        const params = new URLSearchParams(window.location.search);
        const sid = params.get('sightingId');
        if (sid && !initialLoadDone.current) {
          initialLoadDone.current = true;
          const found = res.data.find((s: SightingItem) => s.id === sid);
          if (found) selectSighting(sid, found);
        }
      })
      .catch(console.error)
      .finally(() => setLoading(false));
  }, [projectId, activeFolder, activeTags, activeStatus, activeSort, activeCamera, activeLocationStatus, activeConfidence, selectSighting]);

  const loadMore = useCallback(() => {
    if (!projectId || loadingMore || !hasMore) return;
    const camId = activeCamera === 'all' ? undefined : activeCamera;
    const locStatus = activeLocationStatus === 'all' ? undefined : activeLocationStatus;
    const minConf = activeConfidence === 'all' ? undefined : parseFloat(activeConfidence);
    setLoadingMore(true);
    fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined, activeStatus, activeSort, camId, locStatus, PAGE_SIZE, sightingsOffset, minConf)
      .then(res => {
        setSightings(prev => {
          const existingIds = new Set(prev.map(s => s.id));
          const fresh = res.data.filter((s: SightingItem) => !existingIds.has(s.id));
          return [...prev, ...fresh];
        });
        setHasMore(res.pagination?.hasMore ?? false);
        setSightingsOffset(prev => prev + res.data.length);
      })
      .catch(console.error)
      .finally(() => setLoadingMore(false));
  }, [projectId, activeFolder, activeTags, activeStatus, activeSort, activeCamera, activeLocationStatus, activeConfidence, loadingMore, hasMore, sightingsOffset]);

  // Authenticated SSE subscription for live sighting updates (events contain only {type, sightingId, status})
  // Client always refetches full records through RBAC/redaction HTTP endpoints.
  useEffect(() => {
    if (!projectId) return;

    const unsubscribe = subscribeProjectEvents(projectId, (evt) => {
      if (evt.type === 'sighting.deleted') {
        setSightings(prev => {
          const next = prev.filter(s => s.id !== evt.sightingId);
          setQueryCache(`sightings:${projectId}:root`, next);
          return next;
        });
        return;
      }

      if (evt.type === 'sighting.created') {
        refreshSightings();
        return;
      }

      fetchMapSightingDetail(projectId, evt.sightingId)
        .then(detail => {
          if (!detail) return;
          setSightings(prev => {
            const exists = prev.some(s => s.id === evt.sightingId);
            const next = exists
              ? prev.map(s => (s.id === evt.sightingId
                ? {
                    ...s,
                    ...detail,
                    species: detail.species || s.species,
                    metadata: detail.metadata || s.metadata,
                    mediaUrl: detail.mediaUrl || s.mediaUrl,
                    thumbnailUrl: s.thumbnailUrl || detail.mediaUrl,
                  }
                : s))
              : prev;
            setQueryCache(`sightings:${projectId}:root`, next);
            return next;
          });
        })
        .catch(() => refreshSightings());
    });

    const handleSightingUpdated = (e: Event) => {
      const custom = e as CustomEvent<{ id: string }>;
      const updatedId = custom.detail?.id;
      if (!updatedId || !projectId) {
        refreshSightings();
        return;
      }
      fetchMapSightingDetail(projectId, updatedId).then(detail => {
        if (!detail) return;
        setSightings(prev => {
          const next = prev.map(s => s.id === updatedId ? { 
            ...s, 
            ...detail, 
            species: detail.species || s.species, 
            metadata: detail.metadata || s.metadata 
          } : s);
          setQueryCache(`sightings:${projectId}:root`, next);
          return next;
        });
      }).catch(() => refreshSightings());
    };

    window.addEventListener('sighting-updated', handleSightingUpdated);
    window.addEventListener('refresh-sightings', refreshSightings);

    return () => {
      unsubscribe();
      window.removeEventListener('sighting-updated', handleSightingUpdated);
      window.removeEventListener('refresh-sightings', refreshSightings);
    };
  }, [projectId, refreshSightings]);

  // Smart background live poller for jobs in progress (ensures seamless card updates even if WebSockets drop)
  const hasActiveJobs = sightings.some(s => s.status === 'processing' || s.status === 'unprocessed');

  useEffect(() => {
    if (!projectId || !hasActiveJobs) return;

    const timer = setInterval(() => {
      const camId = activeCamera === 'all' ? undefined : activeCamera;
      const locStatus = activeLocationStatus === 'all' ? undefined : activeLocationStatus;
      const minConf = activeConfidence === 'all' ? undefined : parseFloat(activeConfidence);

      fetchSightings(projectId, activeFolder || undefined, activeTags.join(',') || undefined, activeStatus, activeSort, camId, locStatus, PAGE_SIZE, 0, minConf)
        .then(res => {
          if (!res?.data || res.data.length === 0) return;
          setSightings(prev => {
            const map = new Map(res.data.map((x: SightingItem) => [x.id, x]));
            return prev.map(old => {
              const fresh = map.get(old.id) as SightingItem | undefined;
              if (!fresh) return old;
              return {
                ...old,
                ...fresh,
                species: fresh.species || old.species,
                metadata: fresh.metadata || old.metadata,
                mediaUrl: fresh.mediaUrl || old.mediaUrl,
                thumbnailUrl: fresh.thumbnailUrl || old.thumbnailUrl,
              };
            });
          });
        })
        .catch(() => {});
    }, 3000);

    return () => clearInterval(timer);
  }, [projectId, hasActiveJobs, activeFolder, activeTags, activeStatus, activeSort, activeCamera, activeLocationStatus, activeConfidence]);

  useEffect(() => {
    if (!projectId) return;
    let mounted = true;
    
    const loadInitialData = async () => {
      try {
        const [foldersRes, tagsRes, sightingsRes, camerasRes, countsRes] = await Promise.all([
          fetchFolders(projectId),
          fetchTags(projectId),
          fetchSightings(projectId, undefined, undefined, activeStatus, activeSort, undefined, undefined, PAGE_SIZE, 0),
          fetchCameras(projectId),
          fetchFolderCounts(projectId).catch(() => ({ data: {} }))
        ]);
        if (!mounted) return;
        const filteredFolders = filterSightingFolderTree(foldersRes.data);
        const filteredFlat = (foldersRes.flatList || foldersRes.data).filter(isSightingFolder);
        setFolders(filteredFolders);
        setFlatFolders(filteredFlat);
        if (countsRes.data) setFolderCounts(countsRes.data);
        setTags(Array.isArray(tagsRes) ? tagsRes : (tagsRes as { data?: TagItem[] }).data || []);
        const seen = new Set<string>();
        const uniqueSightings: SightingItem[] = (sightingsRes.data as SightingItem[]).filter(item => {
          if (seen.has(item.id)) return false;
          seen.add(item.id);
          return true;
        });
        setSightings(uniqueSightings);
        setQueryCache(`sightings:${projectId}:root`, uniqueSightings);
        setHasMore(sightingsRes.pagination?.hasMore ?? false);
        setSightingsOffset(uniqueSightings.length);
        setCameras(camerasRes);
        setQueryCache(`cameras:${projectId}`, camerasRes);
        
        // Check URL for sightingId to open modal automatically
        const params = new URLSearchParams(window.location.search);
        const sid = params.get('sightingId');
        if (sid && !initialLoadDone.current) {
          initialLoadDone.current = true;
          const foundIndex = sightingsRes.data.findIndex((s: SightingItem) => s.id === sid);
          if (foundIndex !== -1) {
            selectSighting(sid, sightingsRes.data[foundIndex] as unknown as Record<string, unknown>, {
              clusterSightings: sightingsRes.data.map((x: SightingItem) => x.id),
              currentIndex: foundIndex
            });
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    loadInitialData();

    return () => { mounted = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    refreshSightings();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFolder, activeTags, activeStatus, activeSort, activeCamera, activeLocationStatus, activeConfidence]);

  // 2.10 — Explorer keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const inInput = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;
      if (inInput) return;

      switch (e.key) {
        case 'Escape':
          setSelectedSightings([]);
          setIsSelectionMode(false);
          break;
        case 'a':
        case 'A':
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            setIsSelectionMode(true);
            setSelectedSightings(sightings.map(s => s.id));
          }
          break;
        case 'u':
        case 'U':
          e.preventDefault();
          setIsUploadModalOpen(true);
          break;
        case 'g':
        case 'G':
          e.preventDefault();
          router.push('/review');
          break;
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [sightings, router]);

  const toggleTag = (id: string) => {
    setActiveTags(prev => prev.includes(id) ? prev.filter(t => t !== id) : [...prev, id]);
  };

  const toggleSelection = useCallback((id: string) => {
    setSelectedSightings(prev => prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]);
  }, []);

  const handleGoToReview = useCallback(() => {
    router.push('/review');
  }, [router]);

  const toggleExpand = (folderId: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  // Drag and drop handlers
  const handleDragStart = useCallback((e: React.DragEvent, sightingId: string) => {
    e.dataTransfer.setData('sightingId', sightingId);
    e.dataTransfer.effectAllowed = 'move';
  }, []);

  const handleDragOver = (e: React.DragEvent, folderId: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setDragOverFolder(folderId);
  };

  const handleDragLeave = () => {
    setDragOverFolder(null);
  };

  const handleDropToFolder = async (e: React.DragEvent, targetFolderId: string) => {
    e.preventDefault();
    setDragOverFolder(null);
    const sightingId = e.dataTransfer.getData('sightingId');
    if (!sightingId || !projectId) return;
    try {
      await updateSighting(projectId, sightingId, { folder_id: targetFolderId || null });
      refreshSightings();
    } catch (err) {
      console.error('Drop failed:', err);
    }
  };

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !newFolderName.trim()) return;
    try {
      if (folderToEdit) {
        await updateFolder(projectId, folderToEdit.id, newFolderName.trim(), folderToEdit.version);
      } else {
        await createFolder(projectId, newFolderName.trim(), parentFolderId);
      }
      setIsCreateFolderOpen(false);
      setNewFolderName("");
      setParentFolderId(null);
      setFolderToEdit(null);
      await refreshFolders();
    } catch (err) {
      console.error(err);
      const error = err as Error;
      if (error.message && (error.message.includes('CONFLICT_DUPLICATE') || error.message.includes('already exists'))) {
        toast.error('A folder with this name already exists in this location.');
      } else if (error.message && error.message.includes('CONFLICT_STALE_VERSION')) {
        toast.error('Conflict: This folder was changed by someone else. Please refresh.');
      } else {
        toast.error(error.message || 'Failed to save folder');
      }
    }
  };

  const handleDeleteFolderConfirm = async () => {
    if (!projectId || !deleteFolderDialog) return;
    setIsDeletingFolder(true);
    try {
      await deleteFolder(projectId, deleteFolderDialog.id);
      if (activeFolder === deleteFolderDialog.id) setActiveFolder(null);
      await refreshFolders();
      refreshSightings();
      setDeleteFolderDialog(null);
    } catch (err) {
      console.error(err);
      toast.error('Failed to delete folder');
    } finally {
      setIsDeletingFolder(false);
    }
  };

  const handleCreateSighting = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId) return;
    try {
      await createManualSighting(projectId, {
        notes: newSightingNotes,
        folder_id: activeFolder || null
      });
      setIsModalOpen(false);
      setNewSightingNotes("");
      refreshSightings();
    } catch (err) {
      console.error(err);
    }
  };

  const handleBatchDelete = () => {
    if (!projectId || selectedSightings.length === 0) return;
    setIsBatchDeleteOpen(true);
  };

  const confirmBatchDelete = async () => {
    if (!projectId || selectedSightings.length === 0) return;
    const toDelete = [...selectedSightings];
    setIsBatchDeleteOpen(false);
    // Optimistic UI update: instantly drop from local sightings array
    setSightings(prev => prev.filter(s => !toDelete.includes(s.id)));
    setSelectedSightings([]);
    setIsSelectionMode(false);
    toast.success(`Deleted ${toDelete.length} sighting(s)`);
    try {
      await Promise.allSettled(toDelete.map(id => deleteSighting(projectId, id)));
      invalidateQueryCache(`sightings:${projectId}`);
      refreshFolders();
    } catch {
      toast.error('Failed to complete delete on server');
      refreshSightings();
    }
  };

  const handleBulkMove = async (targetFolderId: string | null) => {
    if (!projectId || selectedSightings.length === 0) return;
    const toMove = [...selectedSightings];
    // Optimistic UI update: update or remove immediately
    if (activeFolder && activeFolder !== 'all' && activeFolder !== targetFolderId) {
      setSightings(prev => prev.filter(s => !toMove.includes(s.id)));
    } else {
      setSightings(prev => prev.map(s => toMove.includes(s.id) ? { ...s, folder_id: targetFolderId } : s));
    }
    setSelectedSightings([]);
    setIsSelectionMode(false);
    toast.success(`Moved ${toMove.length} sighting(s)`);
    try {
      await bulkMoveSightings(projectId, toMove, targetFolderId);
      invalidateQueryCache(`sightings:${projectId}`);
      refreshFolders();
    } catch (err) {
      console.error(err);
      toast.error('Failed to move sightings');
      refreshSightings();
    }
  };


  const selectAll = () => {
    if (selectedSightings.length === sightings.length) {
      setSelectedSightings([]);
    } else {
      setSelectedSightings(sightings.map(s => s.id));
    }
  };

  const handleBulkStaffTriage = async () => {
    if (!projectId || selectedSightings.length === 0) return;
    try {
      await triageHumanActivity(projectId, {
        sighting_ids: selectedSightings,
        triage_status: 'routine_staff',
        notes: 'Triaged in bulk as authorized field staff via Explorer',
      });
      toast.success(`${selectedSightings.length} sighting(s) triaged as Field Staff`);
      setSightings(prev => prev.map(s => {
        if (selectedSightings.includes(s.id)) {
          const meta = s.metadata || {};
          const ha = meta.human_activity || { detected: true };
          return {
            ...s,
            metadata: {
              ...meta,
              human_activity: {
                ...ha,
                triage_status: 'routine_staff',
                triaged_at: new Date().toISOString(),
              }
            }
          };
        }
        return s;
      }));
      setSelectedSightings([]);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Server error';
      toast.error('Failed to triage human activity: ' + msg);
    }
  };

  const [isExporting, setIsExporting] = useState(false);
  const [isDeduplicating, setIsDeduplicating] = useState(false);

  const handleRecomputeSequences = async () => {
    if (!projectId) return;
    setIsDeduplicating(true);
    try {
      const res = await recomputeProjectSequences(projectId);
      toast.success(
        `Sequence Clustering Complete: ${res.data.sequences_created} burst sequences clustered (${res.data.burst_reduction_percent}% reduction), ${res.data.independent_events} independent biological encounters identified.`
      );
      refreshSightings();
    } catch (err: unknown) {
      console.error(err);
      toast.error('Failed to run sequence deduplication');
    } finally {
      setIsDeduplicating(false);
    }
  };

  const handleClearSequences = async () => {
    if (!projectId) return;
    setIsDeduplicating(true);
    try {
      const res = await clearProjectSequences(projectId);
      toast.success(`Burst sequences cleared from ${res.data.cleared} sightings`);
      refreshSightings();
    } catch (err: unknown) {
      console.error(err);
      toast.error('Failed to clear burst sequences');
    } finally {
      setIsDeduplicating(false);
    }
  };

  const handleExport = async (format: 'xlsx' | 'dwc' | 'geojson' | 'kml' | 'camtrap-dp', delivery: 'download' | 'save') => {
    if (!projectId) return;
    setIsExporting(true);
    try {
      const camId = activeCamera === 'all' ? undefined : activeCamera;
      const locStatus = activeLocationStatus === 'all' ? undefined : activeLocationStatus;
      const minConf = activeConfidence === 'all' ? undefined : parseFloat(activeConfidence);
      const result = await exportSightings(
        projectId, 
        activeFolder || undefined, 
        activeTags.length > 0 ? activeTags.join(',') : undefined, 
        activeStatus,
        delivery,
        camId,
        locStatus,
        format,
        minConf
      );
      if (delivery === 'download') {
        const url = window.URL.createObjectURL(result as Blob);
        const a = document.createElement('a');
        a.href = url;
        const dateStr = new Date().toISOString().split('T')[0];
        const ext = format === 'xlsx' ? 'xlsx' : format === 'dwc' ? 'csv' : format === 'geojson' ? 'geojson' : format === 'kml' ? 'kml' : 'zip';
        const prefix = format === 'dwc' ? 'DarwinCore_Sightings' : format === 'geojson' ? 'Sightings_GIS' : format === 'kml' ? 'Sightings_GoogleEarth' : format === 'camtrap-dp' ? 'CamtrapDP_Package' : 'Sightings_Export';
        a.download = `${prefix}_${dateStr}.${ext}`;
        document.body.appendChild(a);
        a.click();
        window.URL.revokeObjectURL(url);
        document.body.removeChild(a);
        toast.success(`Export downloaded: ${prefix}.${ext}`);
      } else {
        toast.success('Export started and will be saved to Documents tab.');
      }
    } catch (err: unknown) {
      console.error(err);
      toast.error('Failed to export sightings');
    } finally {
      setIsExporting(false);
    }
  };

  const handleBulkTag = async () => {
    if (!projectId || selectedSightings.length === 0 || selectedBulkTagIds.length === 0) return;
    setIsBulkTagging(true);
    try {
      await bulkTagSightings(projectId, selectedSightings, selectedBulkTagIds, 'add');
      toast.success(`Successfully tagged ${selectedSightings.length} sightings`);
      setIsBulkTagOpen(false);
      setSelectedBulkTagIds([]);
      refreshSightings();
    } catch (err: unknown) {
      console.error(err);
      toast.error('Failed to apply tags');
    } finally {
      setIsBulkTagging(false);
    }
  };

  if (!projectId) {
    return (
      <div className="flex h-full items-center justify-center bg-base bg-topo-pattern text-foreground p-4">
        <div className="text-center space-y-3 bg-surface border border-border-subtle rounded-md p-8 max-w-sm shadow-xs">
          <FolderOpen className="h-12 w-12 text-muted-foreground/40 mx-auto" />
          <p className="text-lg font-heading font-semibold">No Project Selected</p>
          <p className="text-sm text-muted-foreground">Select a project from the sidebar to explore sightings.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full overflow-hidden bg-base text-foreground relative">
      {/* Mobile Left-Rail Drawer */}
      {mobileRailOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Folders and settings"
          className="fixed inset-0 z-50 md:hidden flex"
        >
          <div
            aria-hidden="true"
            onClick={() => setMobileRailOpen(false)}
            className="fixed inset-0 bg-black/45"
          />
          <div className="relative z-10 w-72 max-w-[85vw] h-full bg-surface border-r border-border-subtle flex flex-col shadow-xl">
            <div className="flex items-center justify-between px-3 h-12 border-b border-border-subtle shrink-0">
              <span className="text-sm font-heading font-semibold">Folders &amp; Settings</span>
              <button
                type="button"
                aria-label="Close folders panel"
                onClick={() => setMobileRailOpen(false)}
                className="h-8 w-8 inline-flex items-center justify-center rounded-md hover:bg-surface-sunken text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex border-b border-border-subtle h-11 shrink-0">
              <button
                type="button"
                onClick={() => setLeftRailTab('folders')}
                className={`flex-1 flex items-center justify-center gap-2 text-xs font-medium ${
                  leftRailTab === 'folders'
                    ? 'border-b-2 border-accent-forest text-foreground'
                    : 'text-muted-foreground'
                }`}
              >
                <Folder className="h-3.5 w-3.5" /> Folders
              </button>
              <button
                type="button"
                onClick={() => setLeftRailTab('settings')}
                className={`flex-1 flex items-center justify-center gap-2 text-xs font-medium ${
                  leftRailTab === 'settings'
                    ? 'border-b-2 border-accent-forest text-foreground'
                    : 'text-muted-foreground'
                }`}
              >
                <Settings className="h-3.5 w-3.5" /> Settings
              </button>
            </div>
            <ScrollArea className="flex-1">
              {leftRailTab === 'folders' ? (
                <div className="p-2 space-y-1">
                  <button
                    type="button"
                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm transition-colors text-left ${
                      !activeFolder
                        ? 'bg-accent-forest text-white font-medium shadow-xs'
                        : 'hover:bg-surface-sunken text-foreground'
                    }`}
                    onClick={() => { setActiveFolder(null); setMobileRailOpen(false); }}
                  >
                    <FolderOpen className={`h-4 w-4 shrink-0 ${!activeFolder ? 'text-white' : 'text-accent-amber-text'}`} />
                    <span className="font-medium flex-1">All Sightings</span>
                    <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-sm ${!activeFolder ? 'bg-white/20 text-white' : 'text-muted-foreground bg-surface-sunken'}`}>{sightings.length}</span>
                  </button>
                  {folders.map(folder => (
                    <FolderNode
                      key={folder.id}
                      folder={folder}
                      activeFolder={activeFolder}
                      expandedFolders={expandedFolders}
                      onSelect={(id) => { setActiveFolder(id); setMobileRailOpen(false); }}
                      onToggleExpand={toggleExpand}
                      onCreateSubfolder={(parentId) => {
                        setFolderToEdit(null);
                        setNewFolderName("");
                        setParentFolderId(parentId);
                        setIsCreateFolderOpen(true);
                        setMobileRailOpen(false);
                      }}
                      onRename={(f) => {
                        setFolderToEdit(f);
                        setNewFolderName(f.name);
                        setParentFolderId(null);
                        setIsCreateFolderOpen(true);
                        setMobileRailOpen(false);
                      }}
                      onDelete={(id, name) => { setDeleteFolderDialog({ id, name }); setMobileRailOpen(false); }}
                      onDragOver={(e, folderId) => handleDragOver(e, folderId)}
                      onDrop={(e, folderId) => handleDropToFolder(e, folderId)}
                      isDragOver={dragOverFolder === folder.id}
                      folderCounts={folderCounts}
                      canManageFolders={canManageFolders}
                    />
                  ))}
                </div>
              ) : (
                <ProjectSettingsPanel />
              )}
            </ScrollArea>
          </div>
        </div>
      )}

      {/* ── Left Rail: Folder Tree / Settings (Desktop) ── */}
      <div className="hidden md:flex w-60 lg:w-64 shrink-0 border-r border-border-subtle bg-surface flex-col">
        <div className="flex border-b border-border-subtle h-12">
          <button
            onClick={() => setLeftRailTab('folders')}
            className={`flex-1 flex items-center justify-center gap-2 text-sm font-medium transition-colors ${
              leftRailTab === 'folders' 
                ? 'border-b-2 border-accent-forest text-foreground' 
                : 'text-muted-foreground hover:bg-surface-sunken hover:text-foreground'
            }`}
          >
            <Folder className="h-4 w-4" /> Folders
          </button>
          <button
            onClick={() => setLeftRailTab('settings')}
            className={`flex-1 flex items-center justify-center gap-2 text-sm font-medium transition-colors ${
              leftRailTab === 'settings' 
                ? 'border-b-2 border-accent-forest text-foreground' 
                : 'text-muted-foreground hover:bg-surface-sunken hover:text-foreground'
            }`}
          >
            <Settings className="h-4 w-4" /> Settings
          </button>
        </div>

        <ScrollArea className="flex-1">
          {leftRailTab === 'folders' ? (
            <div className="p-2 space-y-1">
              <div className="flex items-center justify-between px-2.5 py-1.5 mb-1">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Folders</span>
                {canManageFolders && (
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Create New Root Folder"
                    onClick={() => {
                      setFolderToEdit(null);
                      setParentFolderId(null);
                      setNewFolderName("");
                      setIsCreateFolderOpen(true);
                    }}
                    className="h-7 px-2 text-xs text-accent-forest hover:bg-accent-forest/10 gap-1 rounded-md"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                    <span>New</span>
                  </Button>
                )}
              </div>

              {/* All Sightings root item */}
              <div
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md text-sm cursor-pointer transition-colors ${
                  !activeFolder
                    ? 'bg-accent-forest text-white font-medium shadow-xs'
                    : 'hover:bg-surface-sunken text-foreground'
                }`}
                onClick={() => setActiveFolder(null)}
                onDragOver={(e) => { e.preventDefault(); setDragOverFolder('root'); }}
                onDragLeave={handleDragLeave}
                onDrop={(e) => handleDropToFolder(e, '')}
              >
                <FolderOpen className={`h-4 w-4 shrink-0 ${!activeFolder ? 'text-white' : 'text-accent-amber'}`} />
                <span className="font-medium flex-1">All Sightings</span>
                <span className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                  !activeFolder ? 'bg-white/20 text-white' : 'text-muted-foreground/70 bg-surface-sunken'
                }`}>{sightings.length}</span>
              </div>

              {/* Folder tree */}
              {loading && folders.length === 0 ? (
                <div className="space-y-1 px-2 pt-1">
                  {[1,2,3].map(i => <div key={i} className="h-7 bg-surface-sunken rounded-md animate-pulse" />)}
                </div>
              ) : (
                folders.map(folder => (
                  <FolderNode
                    key={folder.id}
                    folder={folder}
                    activeFolder={activeFolder}
                    expandedFolders={expandedFolders}
                    onSelect={setActiveFolder}
                    onToggleExpand={toggleExpand}
                    onCreateSubfolder={(parentId) => {
                      setFolderToEdit(null);
                      setNewFolderName("");
                      setParentFolderId(parentId);
                      setIsCreateFolderOpen(true);
                    }}
                    onRename={(f) => {
                      setFolderToEdit(f);
                      setNewFolderName(f.name);
                      setParentFolderId(null);
                      setIsCreateFolderOpen(true);
                    }}
                    onDelete={(id, name) => setDeleteFolderDialog({ id, name })}
                    onDragOver={(e, folderId) => handleDragOver(e, folderId)}
                    onDrop={(e, folderId) => handleDropToFolder(e, folderId)}
                    isDragOver={dragOverFolder === folder.id}
                    folderCounts={folderCounts}
                    canManageFolders={canManageFolders}
                  />
                ))
              )}
            </div>
          ) : (
            <ProjectSettingsPanel />
          )}
        </ScrollArea>
      </div>

      {/* ── Main Content ── */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0 bg-base">
        {/* Top Bar - Primary Actions & Core Filters */}
        <div className="border-b border-border-subtle bg-surface flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 shrink-0">
          {/* Left: Mobile Folders toggle + View Filters & Sorting */}
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setMobileRailOpen(true)}
              className="md:hidden h-8 px-2.5 text-xs border-border-subtle bg-surface-sunken shrink-0"
              aria-label="Open folders panel"
            >
              <Folder className="h-3.5 w-3.5 mr-1 text-accent-forest" />
              Folders
            </Button>
            {/* Filter by status */}
            <DropdownMenu>
              <DropdownMenuTrigger title="Filter by status" className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs border border-border-subtle rounded-md bg-surface-sunken hover:bg-surface transition-colors text-foreground focus-visible:ring-2 focus-visible:ring-ring shrink-0 font-medium">
                <Filter className="h-3.5 w-3.5 text-accent-forest" /> 
                <span className="capitalize">{activeStatus === 'all' ? 'Status: All' : activeStatus.replace('_', ' ')}</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-44">
                <DropdownMenuLabel>Status Filter</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'needs_review', label: 'Needs Review' },
                  { value: 'verified', label: 'Verified' },
                  { value: 'human_activity', label: 'Human Activity' },
                  { value: 'ml_failed', label: 'ML Failed' },
                  { value: 'empty', label: 'Blank' }
                ].map(opt => (
                  <DropdownMenuItem key={opt.value} onClick={() => setActiveStatus(opt.value)} className={activeStatus === opt.value ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                    {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Filter by camera */}
            <DropdownMenu>
              <DropdownMenuTrigger title="Filter by camera" className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs border border-border-subtle rounded-lg bg-surface-sunken hover:bg-surface transition-colors text-foreground focus:outline-none shrink-0 font-medium">
                <CameraIcon className="h-3.5 w-3.5 text-muted-foreground" /> 
                <span className="capitalize truncate max-w-28">
                  {activeCamera === 'all' ? 'Camera: All' 
                   : activeCamera === 'unlinked' ? 'Unlinked' 
                   : cameras.find(c => c.id === activeCamera)?.name || 'Camera'}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48 max-h-80 overflow-y-auto">
                <DropdownMenuLabel>Cameras</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setActiveCamera('all')} className={activeCamera === 'all' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  All Cameras
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveCamera('unlinked')} className={activeCamera === 'unlinked' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  Unlinked (No Camera)
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {cameras.map(opt => (
                  <DropdownMenuItem key={opt.id} onClick={() => setActiveCamera(opt.id)} className={activeCamera === opt.id ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                    {opt.name}{opt.is_demo ? ' (Demo)' : ''}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Filter by location */}
            <DropdownMenu>
              <DropdownMenuTrigger title="Filter by location" className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs border border-border-subtle rounded-lg bg-surface-sunken hover:bg-surface transition-colors text-foreground focus:outline-none shrink-0 font-medium">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" /> 
                <span className="capitalize">
                  {activeLocationStatus === 'all' ? 'GPS: All' : activeLocationStatus === 'has_location' ? 'Has Location' : 'No Location'}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-40">
                <DropdownMenuLabel>Location Status</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setActiveLocationStatus('all')} className={activeLocationStatus === 'all' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  All
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveLocationStatus('has_location')} className={activeLocationStatus === 'has_location' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  Has Location
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveLocationStatus('no_location')} className={activeLocationStatus === 'no_location' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  No Location
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* AI Confidence Filter */}
            <DropdownMenu>
              <DropdownMenuTrigger title="Filter by AI confidence" className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs border border-border-subtle rounded-lg bg-surface-sunken hover:bg-surface transition-colors text-foreground focus:outline-none shrink-0 font-medium">
                <Sparkles className="h-3.5 w-3.5 text-accent-forest" /> 
                <span>
                  {activeConfidence === 'all' ? 'Conf: All' : `≥ ${(Number(activeConfidence) * 100).toFixed(0)}%`}
                </span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-52">
                <DropdownMenuLabel>AI Detection Confidence</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {[
                  { value: 'all', label: 'All Confidences' },
                  { value: '0.9', label: '≥ 90% (High Confidence)' },
                  { value: '0.8', label: '≥ 80% (Recommended)' },
                  { value: '0.7', label: '≥ 70%' },
                  { value: '0.5', label: '≥ 50%' },
                ].map(opt => (
                  <DropdownMenuItem 
                    key={opt.value} 
                    onClick={() => setActiveConfidence(opt.value)} 
                    className={activeConfidence === opt.value ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}
                  >
                    {opt.label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Sort */}
            <DropdownMenu>
              <DropdownMenuTrigger title="Sort sightings" className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs border border-border-subtle rounded-lg bg-surface-sunken hover:bg-surface transition-colors text-foreground focus:outline-none shrink-0 font-medium">
                <ArrowDownAZ className="h-3.5 w-3.5 text-muted-foreground" /> 
                <span>Sort</span>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-40">
                <DropdownMenuLabel>Sort By</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setActiveSort('date_desc')} className={activeSort === 'date_desc' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  Date (Newest)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveSort('date_asc')} className={activeSort === 'date_asc' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  Date (Oldest)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveSort('name_asc')} className={activeSort === 'name_asc' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  Name (A-Z)
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setActiveSort('camera_asc')} className={activeSort === 'camera_asc' ? 'bg-accent-forest/10 font-medium text-accent-forest' : ''}>
                  Camera (A-Z)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Reset filters shortcut if any filter is active */}
            {(activeStatus !== 'all' || activeCamera !== 'all' || activeLocationStatus !== 'all' || activeConfidence !== 'all' || activeTags.length > 0) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setActiveStatus('all');
                  setActiveCamera('all');
                  setActiveLocationStatus('all');
                  setActiveConfidence('all');
                  setActiveTags([]);
                }}
                className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground shrink-0"
                title="Reset all filters"
              >
                Reset
              </Button>
            )}
          </div>

          {/* Right: Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {canManageFolders && (
              <Button
                size="sm"
                variant={isSelectionMode ? "default" : "outline"}
                onClick={() => {
                  setIsSelectionMode(!isSelectionMode);
                  if (isSelectionMode) setSelectedSightings([]);
                }}
                className={`h-8 text-xs rounded-lg ${isSelectionMode ? "bg-accent-forest text-white hover:bg-accent-forest/90" : "border-border-subtle bg-surface-sunken hover:bg-surface text-foreground"}`}
              >
                <CheckSquare className="h-3.5 w-3.5 mr-1" />
                {isSelectionMode ? <><X className="h-3 w-3 mr-1" />Exit</>  : 'Select'}
              </Button>
            )}

            {canManageFolders && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  disabled={isDeduplicating}
                  title="Camera trap burst sequence management"
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 text-xs border border-border-subtle rounded-lg bg-surface-sunken hover:bg-surface text-foreground focus:outline-none transition-colors"
                >
                  <Layers className="h-3.5 w-3.5 text-accent-amber" />
                  <span className="hidden sm:inline">{isDeduplicating ? 'Processing...' : 'Burst Sequences'}</span>
                  <ChevronDown className="h-3 w-3 text-muted-foreground" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="bg-surface border-border-subtle w-72">
                  <DropdownMenuLabel>Camtrap DP Burst Clustering</DropdownMenuLabel>
                  <p className="px-2 py-1 text-[11px] text-muted-foreground leading-snug">
                    Groups rapid consecutive triggers (&le;60s) into single biological events to prevent over-counting.
                  </p>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleRecomputeSequences} className="cursor-pointer py-2">
                    <Layers className="h-4 w-4 mr-2 text-accent-amber shrink-0" />
                    <div>
                      <div className="font-medium text-xs">Run Burst Deduplication</div>
                      <div className="text-[10px] text-muted-foreground">Cluster triggers &amp; mark independent events</div>
                    </div>
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={handleClearSequences} className="cursor-pointer py-2 text-error focus:text-error">
                    <X className="h-4 w-4 mr-2 text-error shrink-0" />
                    <div>
                      <div className="font-medium text-xs">Undo / Clear All Sequences</div>
                      <div className="text-[10px] text-muted-foreground">Remove sequence tags &amp; reset to raw frames</div>
                    </div>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger title="Export" disabled={isExporting} className="inline-flex items-center justify-center whitespace-nowrap rounded-lg transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 h-8 px-2.5 text-xs border border-border-subtle bg-surface-sunken hover:bg-surface text-foreground">
                <Download className="mr-1.5 h-3.5 w-3.5" />
                <span className="hidden sm:inline">{isExporting ? 'Exporting...' : 'Export'}</span>
                <ChevronDown className="ml-1 h-3.5 w-3.5 text-muted-foreground" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="bg-surface border-border-subtle w-56">
                <DropdownMenuLabel>Export Data Format</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => handleExport('xlsx', 'download')} className="cursor-pointer flex items-center justify-between">
                  <span>Excel Workbook</span>
                  <span className="text-[10px] text-muted-foreground font-mono">.xlsx</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport('camtrap-dp', 'download')} className="cursor-pointer flex items-center justify-between">
                  <div>
                    <div className="font-medium text-xs">Camtrap DP 1.0 (GBIF)</div>
                    <div className="text-[10px] text-muted-foreground">TDWG Camera Trap ZIP</div>
                  </div>
                  <span className="text-[10px] text-accent-forest font-mono">.zip</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport('dwc', 'download')} className="cursor-pointer flex items-center justify-between">
                  <span>Darwin Core (GBIF)</span>
                  <span className="text-[10px] text-muted-foreground font-mono">.csv</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport('geojson', 'download')} className="cursor-pointer flex items-center justify-between">
                  <span>GIS GeoJSON</span>
                  <span className="text-[10px] text-muted-foreground font-mono">.geojson</span>
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport('kml', 'download')} className="cursor-pointer flex items-center justify-between">
                  <span>Google Earth</span>
                  <span className="text-[10px] text-muted-foreground font-mono">.kml</span>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Save to Project</DropdownMenuLabel>
                <DropdownMenuItem onClick={() => handleExport('xlsx', 'save')} className="cursor-pointer">
                  Save Excel to Documents
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => handleExport('dwc', 'save')} className="cursor-pointer">
                  Save Darwin Core to Documents
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {canUpload && (
              <Button size="sm" onClick={() => setIsUploadModalOpen(true)} className="h-8 text-xs bg-accent-forest text-white hover:bg-accent-forest/90 border-none rounded-lg font-medium px-3">
                <UploadCloud className="h-3.5 w-3.5 mr-1.5" /> Upload
              </Button>
            )}
          </div>
        </div>

        {/* Dedicated Tags Sub-Bar & Live Sighting Summary */}
        <div className="px-4 py-2 border-b border-border-subtle bg-surface-sunken/60 flex items-center justify-between gap-4 shrink-0 min-h-10">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar flex-1 min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground shrink-0 uppercase tracking-wider">
              <Tag className="h-3.5 w-3.5 text-accent-forest" />
              <span>Tags</span>
            </div>
            <div className="h-3.5 w-px bg-border-subtle shrink-0 mx-1" />
            {tags.map(tag => (
              <Badge
                key={tag.id}
                variant="outline"
                className={`cursor-pointer shrink-0 text-xs px-2.5 py-0.5 rounded-full transition-all ${
                  activeTags.includes(tag.id)
                    ? 'bg-accent-forest text-white border-accent-forest font-semibold shadow-xs'
                    : 'bg-surface border-border-subtle hover:border-accent-forest/50 text-foreground hover:bg-surface-sunken'
                }`}
                onClick={() => toggleTag(tag.id)}
              >
                {tag.name}
              </Badge>
            ))}
            {tags.length === 0 && (
              <span className="text-xs text-muted-foreground italic">No tags created yet. Use the Tags page to define classifications.</span>
            )}
            {activeTags.length > 0 && (
              <button
                onClick={() => setActiveTags([])}
                className="text-[11px] text-accent-forest hover:underline shrink-0 font-medium ml-1.5"
              >
                Clear ({activeTags.length})
              </button>
            )}
          </div>

          {/* Inline Sighting Stats */}
          {!loading && sightings.length > 0 && (() => {
            const counts = sightings.reduce<Record<string, number>>((acc, s) => {
              acc[s.status] = (acc[s.status] || 0) + 1;
              return acc;
            }, {});
            const stats = [
              { label: 'Total', value: sightings.length, className: 'text-foreground' },
              counts['needs_review'] ? { label: 'Review', value: counts['needs_review'], className: 'text-accent-amber-text' } : null,
              counts['verified'] ? { label: 'Verified', value: counts['verified'], className: 'text-success' } : null,
              counts['auto_tagged'] ? { label: 'Auto', value: counts['auto_tagged'], className: 'text-accent-forest' } : null,
              (counts['processing'] || counts['unprocessed']) ? { label: 'Processing', value: (counts['processing'] || 0) + (counts['unprocessed'] || 0), className: 'text-muted-foreground' } : null,
              counts['ml_failed'] ? { label: 'Failed', value: counts['ml_failed'], className: 'text-error' } : null,
            ].filter(Boolean) as { label: string; value: number; className: string }[];

            return (
              <div className="hidden sm:flex items-center gap-3 shrink-0 pl-3 border-l border-border-subtle/80">
                {stats.map(stat => (
                  <div key={stat.label} className="flex items-center gap-1.5 text-xs">
                    <span className="text-muted-foreground text-[11px]">{stat.label}:</span>
                    <span className={`font-semibold font-mono text-[11px] ${stat.className}`}>{stat.value}</span>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>

        {/* Dedicated Contextual Floating Selection Action Bar */}
        {selectedSightings.length > 0 && canManageFolders && (
          <div className="mx-3 sm:mx-4 my-2 px-3 sm:px-4 py-2.5 bg-canopy-deep text-white rounded-md shadow-lg border border-white/10 flex flex-wrap items-center justify-between gap-2 shrink-0 z-30">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-2">
                <div className="h-6 w-6 rounded-sm bg-accent-amber-on-dark/20 text-accent-amber-on-dark flex items-center justify-center">
                  <CheckSquare className="h-4 w-4" />
                </div>
                <span className="text-sm font-semibold text-white">
                  {selectedSightings.length} {selectedSightings.length === 1 ? 'sighting' : 'sightings'} selected
                </span>
              </div>
              <Button 
                size="sm" 
                variant="ghost" 
                className="h-7 text-xs text-white/80 hover:text-white hover:bg-white/10" 
                onClick={selectAll}
              >
                {selectedSightings.length === sightings.length ? 'Deselect All' : `Select All (${sightings.length})`}
              </Button>
            </div>

            <div className="flex items-center gap-2">
              {/* Staff Triage */}
              <Button 
                size="sm" 
                variant="outline" 
                onClick={handleBulkStaffTriage}
                title="Mark selected human/vehicle activity as authorized Field Staff"
                className="h-7 text-xs border-sky-400/30 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30"
              >
                <Users className="h-3.5 w-3.5 mr-1.5 text-sky-300" /> 
                Mark Staff
              </Button>

              {/* Bulk Tag */}
              <Button 
                size="sm" 
                variant="outline" 
                onClick={() => {
                  setSelectedBulkTagIds([]);
                  setIsBulkTagOpen(true);
                }}
                className="h-7 text-xs border-white/20 bg-white/10 text-white hover:bg-white/20"
              >
                <Tag className="h-3.5 w-3.5 mr-1.5 text-accent-amber-on-dark" /> 
                Tag ({selectedSightings.length})
              </Button>

              {/* Move */}
              <DropdownMenu>
                <DropdownMenuTrigger title="Move selected to folder" className="inline-flex items-center gap-1.5 h-7 px-3 text-xs border border-white/20 rounded-md bg-white/10 hover:bg-white/20 text-white transition-colors focus:outline-none">
                  <Move className="h-3.5 w-3.5 mr-1" /> Move
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56 max-h-64 overflow-y-auto bg-surface border-border-subtle">
                  <DropdownMenuLabel>Move to folder</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => handleBulkMove(null)}>
                    <FolderOpen className="h-4 w-4 mr-2 text-accent-amber" /> Root (All Sightings)
                  </DropdownMenuItem>
                  {flatFolders.map(f => (
                    <DropdownMenuItem key={f.id} onClick={() => handleBulkMove(f.id)}>
                      <Folder className="h-4 w-4 mr-2 text-accent-amber" /> {f.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {/* Delete */}
              <Button 
                size="sm" 
                variant="destructive" 
                onClick={handleBatchDelete} 
                className="h-7 text-xs bg-red-600 hover:bg-red-700 text-white"
              >
                <Trash className="h-3.5 w-3.5 mr-1" /> Delete
              </Button>

              {/* Exit Selection */}
              <Button 
                size="sm" 
                variant="ghost" 
                onClick={() => {
                  setSelectedSightings([]);
                  setIsSelectionMode(false);
                }}
                className="h-7 w-7 p-0 text-white/70 hover:text-white hover:bg-white/10 rounded-full"
                title="Exit selection mode"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}


        {/* Loading subtle indicator bar */}
        {loading && sightings.length > 0 && (
          <div className="h-1 w-full bg-accent-forest/20 overflow-hidden shrink-0">
            <div className="h-full bg-accent-forest w-1/3 animate-pulse rounded-full" />
          </div>
        )}

        {/* Sighting Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto" ref={scrollElementRef} style={{ overflowAnchor: 'none' }}>
          <div className="p-3 sm:p-5">
            {loading && sightings.length === 0 ? (
              <div 
                style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}
                className="grid gap-4"
              >
                {Array.from({length: 8}).map((_, i) => (
                  <div key={i} className="rounded-md border border-border-subtle overflow-hidden">
                    <div className="aspect-4/3 bg-surface-sunken animate-pulse" />
                    <div className="p-3 space-y-2">
                      <div className="h-3 bg-surface-sunken rounded animate-pulse w-3/4" />
                      <div className="h-2 bg-surface-sunken rounded animate-pulse w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : sightings.length === 0 ? (
              <div className="flex flex-col items-center justify-center p-10 sm:p-16 mt-6 bg-surface bg-topo-pattern border border-dashed border-border-subtle rounded-md text-center">
                <div className="h-14 w-14 bg-accent-forest/10 text-accent-forest rounded-md flex items-center justify-center mb-4">
                  <ImageIcon className="h-7 w-7" />
                </div>
                <h3 className="text-lg font-heading font-semibold mb-2">No sightings found</h3>
                {(activeStatus !== 'all' || activeCamera !== 'all' || activeLocationStatus !== 'all' || activeConfidence !== 'all' || activeTags.length > 0) ? (
                  <>
                    <p className="text-muted-foreground max-w-sm mb-5 text-sm">
                      No sightings match your current filters. Reset filters to view all captures.
                    </p>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setActiveStatus('all');
                        setActiveCamera('all');
                        setActiveLocationStatus('all');
                        setActiveConfidence('all');
                        setActiveTags([]);
                      }}
                    >
                      Reset Filters
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="text-muted-foreground max-w-sm mb-5 text-sm">
                      {activeFolder 
                        ? "This folder is empty. Upload images or drag sightings here."
                        : "Your project is empty. Upload camera trap images to get started."}
                    </p>
                    {canUpload && (
                      <Button onClick={() => setIsUploadModalOpen(true)} className="bg-accent-forest text-white hover:bg-canopy-mid">
                        <UploadCloud className="h-4 w-4 mr-2" /> Upload Images
                      </Button>
                    )}
                  </>
                )}
              </div>
            ) : (
              <div ref={gridContainerRef} style={{ height: `${rowVirtualizer.getTotalSize()}px`, width: '100%', position: 'relative' }}>
                {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                  const itemsInRow = sightings.slice(virtualRow.index * gridCols, virtualRow.index * gridCols + gridCols);
                  return (
                    <div
                      key={virtualRow.index}
                      data-index={virtualRow.index}
                      style={{
                        position: 'absolute',
                        top: 0,
                        left: 0,
                        width: '100%',
                        transform: `translateY(${virtualRow.start}px)`,
                        gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                      }}
                      className="grid gap-4 pb-4"
                    >
                      {itemsInRow.map(s => (
                        <SightingCard
                          key={s.id}
                          s={s}
                          isSelected={selectedSightings.includes(s.id)}
                          isSelectionMode={isSelectionMode}
                          projectId={projectId}
                          sightings={sightings}
                          onSelect={selectSighting}
                          onToggleSelection={toggleSelection}
                          onDragStart={handleDragStart}
                          onGoToReview={handleGoToReview}
                        />
                      ))}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2.2 — Load More button (only when more pages exist) */}
          {hasMore && !loading && (
            <div className="flex justify-center py-6 px-5">
              <Button
                variant="outline"
                className="h-9 px-8 text-sm border-border-subtle gap-2"
                onClick={loadMore}
                disabled={loadingMore}
              >
                {loadingMore ? (
                  <>
                    <div className="h-3.5 w-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                    Loading…
                  </>
                ) : (
                  <>Load More <span className="text-muted-foreground font-mono text-xs">({sightingsOffset} shown)</span></>
                )}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* ── New Manual Sighting Dialog ── */}
      <Dialog open={isModalOpen} onOpenChange={setIsModalOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New Field Note</DialogTitle></DialogHeader>
          <form onSubmit={handleCreateSighting} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="manual-sighting-notes">Observation Notes</Label>
              <Input id="manual-sighting-notes" value={newSightingNotes} onChange={e => setNewSightingNotes(e.target.value)} placeholder="Describe your observation..." required />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button type="submit" className="bg-accent-forest text-white">Save</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Upload Dialog ── */}
      {projectId && (
        <UploadDialog
          isOpen={isUploadModalOpen}
          onClose={() => setIsUploadModalOpen(false)}
          projectId={projectId}
          folderId={activeFolder || undefined}
          onUploadComplete={() => { setIsUploadModalOpen(false); refreshSightings(); }}
        />
      )}

      {/* ── Create / Rename Folder Dialog ── */}
      {/* ── Create / Rename Folder Dialog (Enterprise Redesign) ── */}
      <Dialog open={isCreateFolderOpen} onOpenChange={setIsCreateFolderOpen}>
        <DialogContent className="max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="h-10 w-10 rounded-xl bg-accent-amber/15 text-accent-amber flex items-center justify-center shrink-0">
                <FolderPlus className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-heading font-semibold">
                  {folderToEdit ? 'Rename Folder' : parentFolderId ? 'Create New Subfolder' : 'Create New Folder'}
                </DialogTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {folderToEdit 
                    ? 'Enter a new name for this folder.' 
                    : parentFolderId 
                    ? `Creating inside: ${flatFolders.find(f => f.id === parentFolderId)?.name || 'Parent Folder'}`
                    : 'Organize camera traps and survey deployments in structured folders.'}
                </p>
              </div>
            </div>
          </DialogHeader>

          <form onSubmit={handleCreateFolder} className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <Label htmlFor="folderName" className="text-xs font-semibold text-foreground">
                Folder Name
              </Label>
              <Input
                id="folderName"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="e.g. Ridge Trail Camera Station 04"
                className="h-9 text-sm bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest"
                autoFocus
                required
              />
            </div>

            <DialogFooter className="gap-2 sm:gap-0 pt-2">
              <Button type="button" variant="outline" onClick={() => setIsCreateFolderOpen(false)} className="h-8 text-xs">
                Cancel
              </Button>
              <Button type="submit" className="h-8 text-xs bg-accent-forest text-white hover:opacity-90">
                {folderToEdit ? 'Save Changes' : 'Create Folder'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete Folder Caution Dialog (Enterprise Redesign) ── */}
      <Dialog open={!!deleteFolderDialog} onOpenChange={(open) => !open && setDeleteFolderDialog(null)}>
        <DialogContent className="max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <div className="flex items-center gap-3 mb-1">
              <div className="h-10 w-10 rounded-xl bg-error/15 text-error flex items-center justify-center shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <DialogTitle className="text-lg font-heading font-semibold text-error">
                  Delete Folder
                </DialogTitle>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Permanent removal confirmation
                </p>
              </div>
            </div>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="p-3 bg-error/10 border border-error/20 rounded-xl text-error space-y-1.5">
              <p className="font-semibold text-sm">
                Are you sure you want to delete &ldquo;{deleteFolderDialog?.name}&rdquo;?
              </p>
              <p className="text-foreground/80 leading-relaxed text-xs">
                Deleting this folder will cascade-delete the folder hierarchy and its subfolders.
                {deleteFolderDialog?.id && folderCounts[deleteFolderDialog.id]?.total > 0 && (
                  <span className="block mt-1 font-semibold text-error">
                    Warning: This folder currently contains {folderCounts[deleteFolderDialog.id].total} sightings.
                  </span>
                )}
              </p>
            </div>
            <p className="text-muted-foreground leading-relaxed">
              All associated camera captures and cloud storage files in this folder tree will be permanently purged.
            </p>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <Button variant="outline" size="sm" onClick={() => setDeleteFolderDialog(null)} disabled={isDeletingFolder} className="h-8 text-xs">
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={handleDeleteFolderConfirm} disabled={isDeletingFolder} className="h-8 text-xs">
              {isDeletingFolder ? 'Deleting...' : 'Delete Permanently'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Bulk Tag Dialog ── */}
      <Dialog open={isBulkTagOpen} onOpenChange={setIsBulkTagOpen}>
        <DialogContent className="max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Tag className="h-5 w-5 text-accent-forest" />
              Tag Selected Sightings
            </DialogTitle>
          </DialogHeader>
          <div className="py-2 space-y-4">
            <p className="text-xs text-muted-foreground">
              Select one or more tags to apply to the <strong className="text-foreground">{selectedSightings.length}</strong> selected sightings:
            </p>
            <div className="max-h-60 overflow-y-auto space-y-2 pr-1">
              {tags.length === 0 ? (
                <div className="text-center py-6 text-xs text-muted-foreground">
                  No tags created in this project yet. Create tags in the Tags tab first.
                </div>
              ) : (
                tags.map(t => {
                  const isChecked = selectedBulkTagIds.includes(t.id);
                  return (
                    <label
                      key={t.id}
                      className={`flex items-center justify-between p-2.5 rounded-md border cursor-pointer transition-colors ${
                        isChecked 
                          ? 'bg-accent-forest/10 border-accent-forest text-foreground' 
                          : 'bg-surface-sunken border-border-subtle hover:border-border text-muted-foreground'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => {
                            setSelectedBulkTagIds(prev =>
                              isChecked ? prev.filter(id => id !== t.id) : [...prev, t.id]
                            );
                          }}
                        />
                        <span className="text-sm font-medium">{t.name}</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] uppercase font-mono">
                        {t.type || 'custom'}
                      </Badge>
                    </label>
                  );
                })
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsBulkTagOpen(false)} disabled={isBulkTagging}>
              Cancel
            </Button>
            <Button
              onClick={handleBulkTag}
              disabled={isBulkTagging || selectedBulkTagIds.length === 0}
              className="bg-accent-forest hover:bg-canopy-mid text-white"
            >
              {isBulkTagging ? 'Applying Tags...' : `Apply Tags (${selectedBulkTagIds.length})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Batch Delete Sightings Confirmation Dialog ── */}
      <AlertDialog open={isBatchDeleteOpen} onOpenChange={setIsBatchDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selectedSightings.length} sighting{selectedSightings.length === 1 ? '' : 's'}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the selected sightings and their stored media files. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmBatchDelete}
              className="bg-accent-rust hover:bg-accent-rust/90 text-white"
            >
              Delete Sightings
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
