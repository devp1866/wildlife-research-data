"use client";

import { useEffect, useRef, useCallback, useState, useMemo } from "react";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import Supercluster from "supercluster";
import type { BBox } from "geojson";
import type { PointFeature } from "supercluster";
import { useSightingSelection } from "@/contexts/SightingSelectionContext";
import "leaflet/dist/leaflet.css";
import { useProject } from "@/contexts/ProjectContext";
import { subscribeProjectEvents } from "@/lib/project-events";
import { toast } from "sonner";
import {
  fetchMapSightings,
  exportMapGeoJSON,
  MapSightingPoint,
  fetchCameras,
  Camera,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  MapPin,
  AlertTriangle,
  Download,
  RefreshCw,
  X,
  Crosshair,
  Camera as CameraIcon,
  Moon,
  Sun,
  Flame,
  Search,
  ShieldAlert,
} from "lucide-react";
import { LazyImage } from "@/components/lazy-image";
import { IUCNBadge, HumanActivityBadge } from "@/components/ui/iucn-badge";
import { getQueryCache, setQueryCache } from "@/lib/query-cache";

// Fix Leaflet default icon path issue with webpack/Next.js
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "/leaflet/marker-icon-2x.png",
  iconUrl: "/leaflet/marker-icon.png",
  shadowUrl: "/leaflet/marker-shadow.png",
});

// --- Status color mapping (Design.md palette — no new colors) ---
const STATUS_COLORS: Record<string, string> = {
  needs_review: "#B5720B",   // accent-amber
  auto_tagged: "#2F6B3C",    // accent-forest
  verified: "#2F6B3C",       // accent-forest
  empty: "#9CA3AF",          // neutral gray
  unprocessed: "#9CA3AF",    // neutral gray
  processing: "#9CA3AF",     // neutral gray
  ml_failed: "#A6402F",      // accent-rust
};

function getStatusColor(status: string): string {
  return STATUS_COLORS[status] || "#9CA3AF";
}

function makeMarkerIcon(color: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="24" height="36">
    <path d="M12 0C5.373 0 0 5.373 0 12c0 9 12 24 12 24s12-15 12-24C24 5.373 18.627 0 12 0z" fill="${color}" stroke="white" stroke-width="1.5"/>
    <circle cx="12" cy="12" r="5" fill="white" opacity="0.85"/>
  </svg>`;
  return L.divIcon({
    html: svg,
    className: "",
    iconSize: [24, 36],
    iconAnchor: [12, 36],
    popupAnchor: [0, -38],
  });
}

function makeClusterIcon(count: number, color: string) {
  const size = count > 100 ? 44 : count > 10 ? 38 : 32;
  return L.divIcon({
    html: `<div style="
      background:${color};
      color:white;
      border:2.5px solid white;
      border-radius:50%;
      width:${size}px;
      height:${size}px;
      display:flex;
      align-items:center;
      justify-content:center;
      font-size:${count > 99 ? 11 : 13}px;
      font-weight:700;
      font-family:Inter,sans-serif;
      box-shadow:0 2px 6px rgba(0,0,0,0.25);
    ">${count > 999 ? "999+" : count}</div>`,
    className: "",
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

// --- Types ---
interface Filters {
  folder: string;
  species: string;
  status: string;
  dateFrom: string;
  dateTo: string;
  cameraId?: string;
  locationStatus?: string;
}

// --- Map event component: fires on pan/zoom ---
function BboxWatcher({
  onBboxChange,
}: {
  onBboxChange: (bbox: string) => void;
}) {
  const map = useMapEvents({
    moveend: () => {
      const b = map.getBounds();
      onBboxChange(
        `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`
      );
    },
    zoomend: () => {
      const b = map.getBounds();
      onBboxChange(
        `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`
      );
    },
  });
  return null;
}

// --- Markers layer rendered imperatively (not via react-leaflet Marker to avoid re-render overhead) ---
function MarkersLayer({
  points,
  onMapClick,
  isPickingLocation,
  onLocationPicked,
  onClusterListRequest,
}: {
  points: MapSightingPoint[];
  zoom?: number; // kept for dep-array stability; internal zoom read from map directly
  onMapClick?: (lat: number, lng: number) => void;
  isPickingLocation?: boolean;
  onLocationPicked?: (lat: number, lng: number) => void;
  onClusterListRequest: (points: MapSightingPoint[]) => void;
}) {
  const map = useMap();
  const markersRef = useRef<L.Layer[]>([]);
  const { selectSighting } = useSightingSelection();

  useMapEvents({
    click(e: L.LeafletMouseEvent) {
      if (isPickingLocation && onLocationPicked) {
        onLocationPicked(e.latlng.lat, e.latlng.lng);
      } else if (onMapClick) {
        onMapClick(e.latlng.lat, e.latlng.lng);
      }
    },
  });

  useEffect(() => {
    // Remove old markers
    markersRef.current.forEach((m) => map.removeLayer(m));
    markersRef.current = [];

    if (points.length === 0) return;

    // Build GeoJSON features for Supercluster
    const features: PointFeature<MapSightingPoint & { cluster?: boolean; cluster_id?: number; point_count?: number }>[] = points.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: p,
    }));

    const sc = new Supercluster({ radius: 60, maxZoom: 18 });
    sc.load(features);

    const bounds = map.getBounds();
    const bbox: BBox = [
      bounds.getWest(),
      bounds.getSouth(),
      bounds.getEast(),
      bounds.getNorth(),
    ];

    const clusters = sc.getClusters(bbox, map.getZoom());

    // Collect IDs of all individual (non-cluster) visible sightings for navigation
    const visibleSingleIds: string[] = clusters
      .filter(c => !c.properties.cluster)
      .map(c => (c.properties as { id?: string }).id!)
      .filter(Boolean);

    clusters.forEach((cluster) => {
      const [lng, lat] = cluster.geometry.coordinates;
      const props = cluster.properties as {
        cluster?: boolean;
        cluster_id?: number;
        point_count?: number;
        id?: string;
        status?: string;
      };

      if (props.cluster) {
        const count = props.point_count || 0;
        // Determine dominant status color from cluster leaves
        const leaves = sc.getLeaves(props.cluster_id!, 5);
        const dominantStatus = leaves[0]?.properties?.status || "unprocessed";
        const color = getStatusColor(dominantStatus as string);
        const icon = makeClusterIcon(count, color);
        const marker = L.marker([lat, lng], { icon });
        marker.on("click", () => {
          const expansionZoom = sc.getClusterExpansionZoom(props.cluster_id!);
          const currentZoom = map.getZoom();
          const maxZoom = map.getMaxZoom();
          if (expansionZoom > currentZoom && expansionZoom <= maxZoom) {
            map.setView([lat, lng], Math.min(expansionZoom, maxZoom), { animate: true });
          } else {
            // Points are geographically identical or max zoom reached — show list panel
            const allLeaves = sc.getLeaves(props.cluster_id!, Infinity);
            const clusterPoints = allLeaves.map((l) => l.properties as MapSightingPoint);
            if (clusterPoints.length === 1) {
              // Only one point — open modal directly with no navigation
              selectSighting(clusterPoints[0].id);
            } else {
              onClusterListRequest(clusterPoints);
            }
          }
        });
        marker.addTo(map);
        markersRef.current.push(marker);
      } else {
        const pointData = cluster.properties as MapSightingPoint;
        const status = pointData.status || "unprocessed";
        const id = pointData.id;
        const color = getStatusColor(status);
        const icon = makeMarkerIcon(color);
        const marker = L.marker([lat, lng], { icon });

        const isHuman = pointData.human_activity?.detected;
        const humanType = pointData.human_activity?.type || 'Activity';
        const triageStatus = pointData.human_activity?.triage_status;
        const humanLabel = triageStatus === 'routine_staff' ? 'Routine Staff Patrol' : triageStatus === 'flagged' ? 'Flagged Alert' : 'Unverified Human';

        const tooltipHtml = `
          <div style="font-family: system-ui, sans-serif; font-size: 11px; padding: 2px 0; min-width: 140px; color: #111;">
            <div style="font-weight: 700; text-transform: capitalize; font-size: 12px; margin-bottom: 2px;">
              ${pointData.species || (isHuman ? humanType : 'Wildlife Sighting')}
            </div>
            ${pointData.conservation_status ? `
              <div style="display:inline-block; font-size: 9px; font-weight: 700; padding: 1px 5px; border-radius: 4px; background: #DC2626; color: white; margin-bottom: 4px;">
                IUCN ${pointData.conservation_status}
              </div>
            ` : ''}
            ${isHuman ? `
              <div style="font-size: 10px; color: ${triageStatus === 'routine_staff' ? '#059669' : '#D97706'}; font-weight: 600; margin-bottom: 2px;">
                ${humanLabel}
              </div>
            ` : ''}
            ${pointData.is_obfuscated ? `
              <div style="font-size: 9px; color: #D97706; font-weight: 600; margin-bottom: 2px;">
                🛡️ Fuzzed GPS (Protected Species)
              </div>
            ` : ''}
            <div style="font-size: 10px; color: #6B7280; border-top: 1px solid #E5E7EB; padding-top: 2px; margin-top: 2px;">
              ${pointData.timestamp ? new Date(pointData.timestamp).toLocaleDateString() : 'Unknown date'}
            </div>
          </div>
        `;

        marker.bindTooltip(tooltipHtml, {
          direction: 'top',
          offset: [0, -36],
          opacity: 0.96,
        });

        marker.on("click", () => {
          const idx = visibleSingleIds.indexOf(id);
          // Pass all visible sightings as nav context so arrows appear in the modal
          selectSighting(id, undefined, {
            clusterSightings: visibleSingleIds,
            currentIndex: idx !== -1 ? idx : 0,
          });
        });
        marker.addTo(map);
        markersRef.current.push(marker);
      }
    });

    return () => {
      markersRef.current.forEach((m) => map.removeLayer(m));
      markersRef.current = [];
    };
  }, [points, map, isPickingLocation, onLocationPicked, onClusterListRequest, selectSighting]);

  return null;
}

// --- Activity Heatmap Layer (HTML5 Canvas overlay on Leaflet) ---
function HeatmapLayer({ points }: { points: MapSightingPoint[] }) {
  const map = useMap();

  useEffect(() => {
    if (!map) return;

    // Create canvas container in map overlay pane
    const canvas = L.DomUtil.create("canvas", "leaflet-heatmap-layer") as HTMLCanvasElement;
    canvas.style.position = "absolute";
    canvas.style.pointerEvents = "none";
    canvas.style.zIndex = "350";
    map.getPanes().overlayPane.appendChild(canvas);

    const redraw = () => {
      const size = map.getSize();
      const bounds = map.getBounds();
      const topLeft = map.latLngToLayerPoint(bounds.getNorthWest());

      canvas.width = size.x;
      canvas.height = size.y;
      L.DomUtil.setPosition(canvas, topLeft);

      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, size.x, size.y);

      if (points.length === 0) return;

      // Dynamic radius scaling with zoom level
      const currentZoom = map.getZoom();
      const radius = Math.max(22, Math.min(65, currentZoom * 4.5));

      // Draw additive radial density gradient for each point
      points.forEach((p) => {
        const pt = map.latLngToContainerPoint([p.lat, p.lng]);
        if (
          pt.x < -radius ||
          pt.x > size.x + radius ||
          pt.y < -radius ||
          pt.y > size.y + radius
        ) {
          return;
        }

        const gradient = ctx.createRadialGradient(pt.x, pt.y, 2, pt.x, pt.y, radius);
        gradient.addColorStop(0, "rgba(239, 68, 68, 0.45)");   // Core red
        gradient.addColorStop(0.3, "rgba(245, 158, 11, 0.35)"); // Mid amber
        gradient.addColorStop(0.65, "rgba(16, 185, 129, 0.22)"); // Outer forest green
        gradient.addColorStop(1, "rgba(16, 185, 129, 0)");      // Transparent boundary

        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
        ctx.fill();
      });
    };

    redraw();
    map.on("move", redraw);
    map.on("zoom", redraw);
    map.on("resize", redraw);

    return () => {
      map.off("move", redraw);
      map.off("zoom", redraw);
      map.off("resize", redraw);
      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }
    };
  }, [map, points]);

  return null;
}

// --- Cluster List Panel ---
function ClusterListPanel({
  points,
  projectId,
  onClose,
}: {
  points: MapSightingPoint[];
  projectId: string;
  onClose: () => void;
}) {
  const { selectSighting } = useSightingSelection();

  return (
    <div className="absolute top-4 right-4 w-80 bg-white shadow-xl rounded-xl border border-border-subtle z-1000 overflow-hidden flex flex-col max-h-[80vh]">
      <div className="flex items-center justify-between px-4 py-3 border-b border-border-subtle bg-surface-sunken">
        <h3 className="font-heading font-semibold text-sm">
          {points.length} Sightings here
        </h3>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>
      <div className="overflow-y-auto p-2 space-y-2">
        {points.map((p, index) => (
          <div
            key={p.id}
            onClick={() => selectSighting(p.id, p as unknown as Record<string, unknown>, {
              clusterSightings: points.map(pt => pt.id),
              currentIndex: index
            })}
            className="flex items-center gap-3 p-2 hover:bg-surface-sunken rounded-lg cursor-pointer border border-transparent hover:border-border-subtle transition-colors"
          >
            {p.thumbnail_key ? (
              <div className="w-12 h-12 rounded border border-border-subtle shrink-0 overflow-hidden relative">
                <LazyImage
                  projectId={projectId}
                  sighting={{ id: p.id, s3_object_key: p.thumbnail_key }}
                  imgClassName="object-cover"
                />
              </div>
            ) : (
              <div className="w-12 h-12 rounded bg-surface-sunken flex items-center justify-center border border-border-subtle shrink-0 text-muted-foreground/30">
                <CameraIcon className="h-5 w-5" />
              </div>
            )}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between mb-0.5">
                <p className="text-sm font-medium truncate capitalize">
                  {p.species || (p.human_activity?.detected ? `${p.human_activity.type || 'Human'} Activity` : "Unknown Species")}
                </p>
                <div
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getStatusColor(p.status) }}
                  title={p.status}
                />
              </div>
              <div className="flex flex-wrap items-center gap-1.5 my-1">
                {p.conservation_status && (
                  <IUCNBadge status={p.conservation_status} size="xs" />
                )}
                {p.human_activity?.detected && (
                  <HumanActivityBadge 
                    triageStatus={p.human_activity.triage_status} 
                    type={p.human_activity.type} 
                    size="xs" 
                  />
                )}
                {p.is_obfuscated && (
                  <span className="inline-flex items-center gap-0.5 text-[9px] font-medium bg-amber-500/10 text-amber-500 border border-amber-500/20 px-1.5 py-0.2 rounded-full" title="Coordinates fuzzed for endangered species protection">
                    <ShieldAlert className="w-2.5 h-2.5" /> Fuzzed GPS
                  </span>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {p.timestamp ? new Date(p.timestamp).toLocaleString() : "No date"}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// --- Main MapView component ---
export default function MapView() {
  const { activeProjectId, hasPermission } = useProject();

  const [bbox, setBbox] = useState<string>("");
  const [zoom, setZoom] = useState(10);
  const [points, setPoints] = useState<MapSightingPoint[]>([]);
  const [noLocationCount, setNoLocationCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [filters, setFilters] = useState<Filters>({
    folder: "",
    species: "",
    status: "",
    dateFrom: "",
    dateTo: "",
    cameraId: "",
    locationStatus: "",
  });
  const [cameras, setCameras] = useState<Camera[]>([]);

  // Manual location picking
  const [isPickingLocation, setIsPickingLocation] = useState(false);
  const [pickedLocation, setPickedLocation] = useState<{ lat: number; lng: number } | null>(null);
  
  // Cluster list panel state
  const [clusterListPoints, setClusterListPoints] = useState<MapSightingPoint[] | null>(null);

  // Dark map tiles toggle (2.6)
  const [darkTiles, setDarkTiles] = useState(false);

  // Activity Heatmap toggle
  const [showHeatmap, setShowHeatmap] = useState(false);

  // Refs to avoid stale closures in event handlers
  const activeProjectIdRef = useRef(activeProjectId);
  const bboxRef = useRef(bbox);
  const filtersRef = useRef(filters);
  
  useEffect(() => {
    activeProjectIdRef.current = activeProjectId;
    bboxRef.current = bbox;
    filtersRef.current = filters;
  }, [activeProjectId, bbox, filters]);

  useEffect(() => {
    if (!activeProjectId) return;
    fetchCameras(activeProjectId)
      .then(setCameras)
      .catch(() => setCameras([]));
  }, [activeProjectId]);

  const fetchPoints = useCallback(
    async (currentBbox: string, currentFilters: Filters) => {
      const projectId = activeProjectIdRef.current;
      if (!projectId || !currentBbox) return;

      const cacheKey = `map:${projectId}:${currentBbox}:${JSON.stringify(currentFilters)}`;
      const cached = getQueryCache<{ data: MapSightingPoint[]; noLocationCount: number }>(cacheKey);
      if (cached) {
        setPoints(cached.data);
        setNoLocationCount(cached.noLocationCount);
        setLoading(false);
      } else {
        setLoading(true);
      }

      try {
        const result = await fetchMapSightings(projectId, {
          bbox: currentBbox,
          folder: currentFilters.folder || null,
          species: currentFilters.species || null,
          status: currentFilters.status || null,
          dateFrom: currentFilters.dateFrom || null,
          dateTo: currentFilters.dateTo || null,
          cameraId: currentFilters.cameraId || null,
          locationStatus: currentFilters.locationStatus || null,
        });
        setPoints(result.data);
        setNoLocationCount(result.noLocationCount);
        setQueryCache(cacheKey, result);
      } catch (err) {
        console.error("Failed to fetch map sightings:", err);
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const handleMapRef = useCallback(
    (map: L.Map | null) => {
      if (!map) return;
      const b = map.getBounds();
      const initialBbox = `${b.getWest()},${b.getSouth()},${b.getEast()},${b.getNorth()}`;
      setBbox(initialBbox);
      setZoom(map.getZoom());
      fetchPoints(initialBbox, filters);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const handleZoom = useCallback((newZoom: number) => {
    setZoom(newZoom);
  }, []);

  // Remove popup logic as we now use centralized sighting selection directly

  // Handle cluster list clicks
  const handleClusterListRequest = useCallback((points: MapSightingPoint[]) => {
    setClusterListPoints(points);
  }, []);

  // Authenticated SSE subscription — triggers viewport refetch via RBAC/redaction API on changes
  useEffect(() => {
    if (!activeProjectId) return;

    const unsubscribe = subscribeProjectEvents(activeProjectId, () => {
      fetchPoints(bboxRef.current, filtersRef.current);
    });

    return () => {
      unsubscribe();
    };
  }, [activeProjectId, fetchPoints]);



  const handleFilterChange = (key: keyof Filters, value: string) => {
    const next = { ...filters, [key]: value };
    setFilters(next);
    if (bbox) fetchPoints(bbox, next);
  };

  const handleGeoJSONExport = async () => {
    if (!activeProjectId) return;
    try {
      const blob = await exportMapGeoJSON(activeProjectId, {
        bbox: bbox || null,
        folder: filters.folder || null,
        species: filters.species || null,
        status: filters.status || null,
        dateFrom: filters.dateFrom || null,
        dateTo: filters.dateTo || null,
        cameraId: filters.cameraId || null,
        locationStatus: filters.locationStatus || null,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "sightings_export.geojson";
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      console.error("GeoJSON export failed:", err);
      toast.error("Failed to export GeoJSON. Please try again.");
    }
  };

  const handleLocationPicked = (lat: number, lng: number) => {
    setPickedLocation({ lat, lng });
    setIsPickingLocation(false);
  };

  const memoPoints = useMemo(() => points, [points]);

  if (!activeProjectId) {
    return (
      <div className="flex-1 flex items-center justify-center bg-base bg-topo-pattern p-6 h-full">
        <div className="flex flex-col items-center gap-3 text-muted-foreground text-center max-w-xs bg-surface border border-border-subtle rounded-md p-8 shadow-xs">
          <MapPin className="h-10 w-10 opacity-40" />
          <p className="font-heading font-semibold text-foreground">No Project Selected</p>
          <p className="text-sm">Select or create a project to view the map.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-base">
      {/* Map View Top Bar (wraps cleanly on mobile) */}
      <div className="min-h-14 px-3 sm:px-4 py-2 bg-surface border-b border-border-subtle flex flex-wrap items-center justify-between gap-2 shrink-0">
        {/* Left: Title + Filters */}
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="flex items-center gap-1.5 shrink-0 pr-1">
            <MapPin className="h-4 w-4 text-accent-sky shrink-0" />
            <span className="text-sm font-heading font-semibold text-foreground whitespace-nowrap hidden sm:inline">
              Map View
            </span>
          </div>

          <div className="relative shrink-0 w-36">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              aria-label="Filter by species"
              className="h-8 text-xs pl-8 w-full bg-surface-sunken border-border-subtle"
              placeholder="Filter species…"
              value={filters.species}
              onChange={(e) => handleFilterChange("species", e.target.value)}
            />
          </div>

          <Select
            value={filters.status || "all"}
            onValueChange={(v) => handleFilterChange("status", (v ?? "all") === "all" ? "" : (v ?? ""))}
          >
            <SelectTrigger className="h-8 text-xs w-32 shrink-0 bg-surface-sunken border-border-subtle">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="needs_review">Needs Review</SelectItem>
              <SelectItem value="human_activity">Human Activity</SelectItem>
              <SelectItem value="auto_tagged">Auto Tagged</SelectItem>
              <SelectItem value="verified">Verified</SelectItem>
              <SelectItem value="empty">Empty</SelectItem>
              <SelectItem value="ml_failed">ML Failed</SelectItem>
            </SelectContent>
          </Select>

          <Select
            value={filters.cameraId || "all"}
            onValueChange={(v) => handleFilterChange("cameraId", (v ?? "all") === "all" ? "" : (v ?? ""))}
          >
            <SelectTrigger className="h-8 text-xs w-32 shrink-0 bg-surface-sunken border-border-subtle">
              <SelectValue placeholder="Camera" />
            </SelectTrigger>
            <SelectContent className="max-h-60 overflow-y-auto">
              <SelectItem value="all">All Cameras</SelectItem>
              <SelectItem value="unlinked">Unlinked</SelectItem>
              {cameras.map(c => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}{c.is_demo ? ' (Demo)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={filters.locationStatus || "all"}
            onValueChange={(v) => handleFilterChange("locationStatus", (v ?? "all") === "all" ? "" : (v ?? ""))}
          >
            <SelectTrigger className="h-8 text-xs w-32 shrink-0 bg-surface-sunken border-border-subtle">
              <SelectValue placeholder="Location" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Locations</SelectItem>
              <SelectItem value="has_location">Has Location</SelectItem>
              <SelectItem value="no_location">No Location</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {/* Right: Map View & Action Tools */}
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            variant="outline"
            size="sm"
            className="h-8 text-xs border-border-subtle bg-surface-sunken hover:bg-surface text-foreground"
            onClick={() => bbox && fetchPoints(bbox, filters)}
            disabled={loading}
            title="Refresh map points"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span className="hidden md:inline ml-1.5">Refresh</span>
          </Button>

          {/* Activity Heatmap Toggle */}
          <Button
            variant="outline"
            size="sm"
            aria-pressed={showHeatmap}
            className={`h-8 text-xs border-border-subtle transition-colors ${
              showHeatmap 
                ? 'bg-accent-amber/15 border-accent-amber/40 text-accent-amber-text font-semibold hover:bg-accent-amber/20' 
                : 'bg-surface-sunken hover:bg-surface text-foreground hover:text-accent-amber-text'
            }`}
            onClick={() => setShowHeatmap(h => !h)}
            title={showHeatmap ? 'Disable Corridor Density Heatmap' : 'Enable Corridor Density Heatmap'}
          >
            <Flame className={`h-3.5 w-3.5 mr-1 ${showHeatmap ? 'text-accent-amber-text fill-accent-amber-text' : 'text-muted-foreground'}`} />
            <span className="hidden sm:inline">{showHeatmap ? 'Heatmap On' : 'Heatmap'}</span>
          </Button>

          {/* Dark / Light basemap toggle */}
          <Button
            variant="outline"
            size="sm"
            className={`h-8 text-xs border-border-subtle transition-colors ${
              darkTiles ? 'bg-slate-800 border-slate-600 text-slate-100 hover:bg-slate-700' : 'bg-surface-sunken hover:bg-surface text-foreground'
            }`}
            onClick={() => setDarkTiles(d => !d)}
            title={darkTiles ? 'Switch to light map' : 'Switch to dark map'}
          >
            {darkTiles ? <Sun className="h-3.5 w-3.5 sm:mr-1.5" /> : <Moon className="h-3.5 w-3.5 sm:mr-1.5" />}
            <span className="hidden sm:inline">{darkTiles ? 'Light' : 'Dark'}</span>
          </Button>

          {hasPermission('sightings.download') && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs border-border-subtle bg-surface-sunken hover:bg-surface text-foreground hidden lg:inline-flex"
              onClick={handleGeoJSONExport}
              title="Export visible points as GeoJSON"
            >
              <Download className="h-3.5 w-3.5 mr-1.5" />
              GeoJSON
            </Button>
          )}

          <Button
            variant={isPickingLocation ? "default" : "outline"}
            size="sm"
            className={`h-8 text-xs ${
              isPickingLocation 
                ? "bg-accent-sky text-white border-accent-sky hover:bg-accent-sky/90" 
                : "border-border-subtle bg-surface-sunken hover:bg-surface text-foreground"
            }`}
            onClick={() => {
              setIsPickingLocation(!isPickingLocation);
              setPickedLocation(null);
            }}
            title="Click on the map to select a coordinate location"
          >
            <Crosshair className="h-3.5 w-3.5 mr-1.5" />
            <span className="hidden sm:inline">{isPickingLocation ? "Pick on map…" : "Pick Loc."}</span>
          </Button>
        </div>
      </div>

      {/* No-location warning banner */}
      {noLocationCount > 0 && (
        <div className="flex items-center gap-2 px-4 py-2 bg-accent-amber/10 border-b border-accent-amber/20 text-sm text-accent-amber-text">
          <AlertTriangle className="h-4 w-4 text-accent-amber-text shrink-0" />
          <span>
            <strong>{noLocationCount}</strong> sighting
            {noLocationCount !== 1 ? "s have" : " has"} no location set and are not shown on the map.
          </span>
        </div>
      )}

      {/* Picked location display */}
      {pickedLocation && (
        <div className="flex items-center gap-2 px-4 py-2 bg-accent-sky/10 border-b border-accent-sky/20 text-sm text-sky-900">
          <Crosshair className="h-4 w-4 text-accent-sky shrink-0" />
          <span>
            Location picked:{" "}
            <span className="font-mono">
              {pickedLocation.lat.toFixed(6)}, {pickedLocation.lng.toFixed(6)}
            </span>
          </span>
          <button
            type="button"
            aria-label="Dismiss picked location"
            onClick={() => setPickedLocation(null)}
            className="ml-auto text-sky-700 hover:text-sky-900 transition-colors p-1 rounded-sm"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Map container */}
      <div className="flex-1 relative">
        <MapContainer
          center={[20.5937, 78.9629]}
          zoom={5}
          style={{ height: "100%", width: "100%" }}
          zoomControl={true}
          className="z-0"
        >
          <InitialBboxCapture onBboxReady={handleMapRef} />
          <TileLayer
            key={darkTiles ? "osm-dark" : "osm-light"}
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
            className={darkTiles ? "map-tiles-dark" : ""}
          />
          <BboxWatcher
            onBboxChange={(newBbox) => {
              setBbox(newBbox);
              fetchPoints(newBbox, filtersRef.current);
            }}
          />
          <ZoomTracker onZoomChange={handleZoom} />
          {showHeatmap && <HeatmapLayer points={memoPoints} />}
          <MarkersLayer
            points={memoPoints}
            zoom={zoom}
            isPickingLocation={isPickingLocation}
            onLocationPicked={handleLocationPicked}
            onClusterListRequest={handleClusterListRequest}
          />
        </MapContainer>

        {/* Empty state — shown when loaded but no sightings have GPS */}
        {!loading && points.length === 0 && (
          <div
            className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"
            style={{ zIndex: 500 }}
          >
            <div className="bg-surface/95 backdrop-blur-sm rounded-md border border-border-subtle shadow-lg p-6 sm:p-8 max-w-sm mx-4 text-center pointer-events-auto">
              <MapPin className="h-10 w-10 mx-auto text-muted-foreground/40 mb-4" />
              <h3 className="font-heading font-semibold text-foreground mb-2">No sightings on the map</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                None of your sightings in this view have GPS coordinates. Assign a camera with a known location, or manually set a location on individual sightings in the Explorer.
              </p>
            </div>
          </div>
        )}

        {/* Cluster List Panel */}
        {clusterListPoints && (
          <ClusterListPanel
            points={clusterListPoints}
            projectId={activeProjectId}
            onClose={() => setClusterListPoints(null)}
          />
        )}

        {/* Loading overlay */}
        {loading && (
          <div 
            className="absolute bottom-4 left-1/2 -translate-x-1/2 bg-white/90 backdrop-blur-sm px-3 py-1.5 rounded-full shadow-md flex items-center gap-2 text-xs font-medium text-foreground border border-border-subtle"
            style={{ zIndex: 1000 }}
          >
            <div className="h-3.5 w-3.5 rounded-full border-2 border-accent-forest border-t-transparent animate-spin" />
            Fetching sightings…
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="px-4 py-2 bg-surface border-t border-border-subtle flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
        <span className="font-medium text-foreground">Legend:</span>
        {[
          { label: "Needs Review", color: "#B5720B" },
          { label: "Auto Tagged / Verified", color: "#2F6B3C" },
          { label: "Empty / Unprocessed", color: "#9CA3AF" },
          { label: "ML Failed", color: "#A6402F" },
        ].map(({ label, color }) => (
          <span key={label} className="flex items-center gap-1.5">
            <span
              className="inline-block h-3 w-3 rounded-full border border-white shadow-sm"
              style={{ backgroundColor: color }}
            />
            {label}
          </span>
        ))}
        <span className="inline-flex items-center gap-1 text-[11px] text-accent-amber-text font-medium">
          <ShieldAlert className="w-3 h-3" /> Fuzzed GPS on IUCN CR/EN (Restricted)
        </span>
        <span className="sm:ml-auto text-xs font-mono tabular-nums">
          {points.length} point{points.length !== 1 ? "s" : ""} in view
        </span>
      </div>
    </div>
  );
}

// Separate component to track zoom (can't use useMapEvents inside MapContainer directly)
function ZoomTracker({ onZoomChange }: { onZoomChange: (z: number) => void }) {
  useMapEvents({
    zoomend: (e) => onZoomChange(e.target.getZoom()),
  });
  return null;
}

// Captures the initial bounding box once the Leaflet map is mounted.
// This avoids the need for whenCreated (removed in react-leaflet v4).
function InitialBboxCapture({ onBboxReady }: { onBboxReady: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    onBboxReady(map);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
