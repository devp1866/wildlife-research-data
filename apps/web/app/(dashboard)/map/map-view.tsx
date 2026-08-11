"use client";

import { useEffect, useRef, useCallback, useState, useMemo } from "react";
import { MapContainer, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import Supercluster from "supercluster";
import type { BBox } from "geojson";
import type { PointFeature } from "supercluster";
import "leaflet/dist/leaflet.css";
import { useProject } from "@/contexts/ProjectContext";
import { supabase } from "@/lib/supabase-client";
import {
  fetchMapSightings,
  fetchMapSightingDetail,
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
  ExternalLink,
  Crosshair,
  Camera as CameraIcon,
} from "lucide-react";
import { LazyImage } from "@/components/lazy-image";

// Fix Leaflet default icon path issue with webpack/Next.js
delete (L.Icon.Default.prototype as unknown as Record<string, unknown>)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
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

interface PopupDetail {
  id: string;
  species?: { common_name?: string; scientific_name?: string };
  cameras?: { name?: string; is_demo?: boolean } | null;
  status: string;
  timestamp?: string;
  mediaUrl?: string | null;
  metadata?: { confidence?: number };
  notes?: string;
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
  zoom,
  onPopupRequest,
  onMapClick,
  isPickingLocation,
  onLocationPicked,
  onClusterListRequest,
}: {
  points: MapSightingPoint[];
  zoom: number;
  onPopupRequest: (id: string) => void;
  onMapClick?: (lat: number, lng: number) => void;
  isPickingLocation: boolean;
  onLocationPicked: (lat: number, lng: number) => void;
  onClusterListRequest: (points: MapSightingPoint[]) => void;
}) {
  const map = useMap();
  const markersRef = useRef<L.Layer[]>([]);

  useMapEvents({
    click: (e) => {
      if (isPickingLocation) {
        onLocationPicked(e.latlng.lat, e.latlng.lng);
        if (onMapClick) onMapClick(e.latlng.lat, e.latlng.lng);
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

    const clusters = sc.getClusters(bbox, zoom);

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
            // Points are geographically identical or max zoom reached
            const allLeaves = sc.getLeaves(props.cluster_id!, Infinity);
            onClusterListRequest(allLeaves.map((l) => l.properties as MapSightingPoint));
          }
        });
        marker.addTo(map);
        markersRef.current.push(marker);
      } else {
        const status = props.status || "unprocessed";
        const id = props.id!;
        const color = getStatusColor(status);
        const icon = makeMarkerIcon(color);
        const marker = L.marker([lat, lng], { icon });
        marker.on("click", () => onPopupRequest(id));
        marker.addTo(map);
        markersRef.current.push(marker);
      }
    });

    return () => {
      markersRef.current.forEach((m) => map.removeLayer(m));
      markersRef.current = [];
    };
  }, [points, zoom, map, onPopupRequest, isPickingLocation, onLocationPicked, onClusterListRequest]);

  return null;
}

// --- Popup panel (rendered as a React sidebar panel, not a Leaflet popup) ---
function PopupPanel({
  detail,
  loading,
  onClose,
}: {
  detail: PopupDetail | null;
  loading: boolean;
  onClose: () => void;
}) {
  if (!detail && !loading) return null;

  const statusColor = detail ? getStatusColor(detail.status) : "#9CA3AF";
  const confidence = detail?.metadata?.confidence;

  return (
    <div className="absolute right-4 top-4 w-72 bg-white rounded-xl shadow-2xl border border-border-subtle overflow-hidden" style={{ zIndex: 1000 }}>
      <div className="flex items-center justify-between px-4 py-3 border-b border-border-subtle">
        <span className="font-heading font-semibold text-sm text-foreground">
          Sighting Detail
        </span>
        <button
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-32">
          <div className="h-6 w-6 rounded-full border-4 border-accent-forest border-t-transparent animate-spin" />
        </div>
      ) : detail ? (
        <div className="p-4 space-y-3">
          {detail.mediaUrl && (
            <div className="aspect-video rounded-lg overflow-hidden bg-surface-sunken">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={detail.mediaUrl}
                alt="Sighting"
                className="w-full h-full object-cover"
              />
            </div>
          )}
          <div className="space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium text-white"
                style={{ backgroundColor: statusColor }}
              >
                {detail.status.replace(/_/g, " ")}
              </span>
              {detail.cameras?.is_demo && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-accent-amber/15 text-accent-amber border border-accent-amber/30 uppercase tracking-wide">
                  Demo
                </span>
              )}
            </div>
            {detail.cameras?.name && (
              <div>
                <p className="text-xs text-muted-foreground">Camera</p>
                <p className="text-xs font-medium text-foreground">{detail.cameras.name}</p>
              </div>
            )}
            {detail.species?.common_name && (
              <div>
                <p className="text-xs text-muted-foreground">Species</p>
                <p className="text-sm font-medium text-foreground">
                  {detail.species.common_name}
                </p>
                {detail.species?.scientific_name && (
                  <p className="text-xs text-muted-foreground font-mono italic">
                    {detail.species.scientific_name}
                  </p>
                )}
              </div>
            )}
            {confidence !== undefined && confidence !== null && (
              <div>
                <p className="text-xs text-muted-foreground">Confidence</p>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1.5 rounded-full bg-surface-sunken overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent-forest transition-all"
                      style={{ width: `${Math.round(confidence * 100)}%` }}
                    />
                  </div>
                  <span className="text-xs font-mono text-foreground">
                    {Math.round(confidence * 100)}%
                  </span>
                </div>
              </div>
            )}
            {detail.timestamp && (
              <div>
                <p className="text-xs text-muted-foreground">Timestamp</p>
                <p className="text-xs font-mono text-foreground">
                  {new Date(detail.timestamp).toLocaleString()}
                </p>
              </div>
            )}
            {detail.notes && (
              <div>
                <p className="text-xs text-muted-foreground">Notes</p>
                <p className="text-xs text-foreground">{detail.notes}</p>
              </div>
            )}
          </div>
          <a
            href={`/explorer?sightingId=${detail.id}`}
            className="flex items-center gap-1.5 text-xs font-medium text-accent-forest hover:underline"
            target="_blank"
            rel="noopener noreferrer"
          >
            View Full Details <ExternalLink className="h-3 w-3" />
          </a>
        </div>
      ) : null}
    </div>
  );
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
        {points.map((p) => (
          <a
            key={p.id}
            href={`/explorer?sightingId=${p.id}`}
            target="_blank"
            rel="noopener noreferrer"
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
                <p className="text-sm font-medium truncate">
                  {p.species || "Unknown Species"}
                </p>
                <div
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: getStatusColor(p.status) }}
                  title={p.status}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {p.timestamp ? new Date(p.timestamp).toLocaleString() : "No date"}
              </p>
            </div>
          </a>
        ))}
      </div>
    </div>
  );
}

// --- Main MapView component ---
export default function MapView() {
  const { activeProjectId } = useProject();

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

  // Popup state
  const [popupId, setPopupId] = useState<string | null>(null);
  const [popupDetail, setPopupDetail] = useState<PopupDetail | null>(null);
  const [popupLoading, setPopupLoading] = useState(false);

  // Manual location picking
  const [isPickingLocation, setIsPickingLocation] = useState(false);
  const [pickedLocation, setPickedLocation] = useState<{ lat: number; lng: number } | null>(null);
  
  // Cluster list panel state
  const [clusterListPoints, setClusterListPoints] = useState<MapSightingPoint[] | null>(null);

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
      setLoading(true);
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

  // Handle single marker popup request
  const handlePopupRequest = useCallback((id: string) => {
    setPopupId(id);
    setClusterListPoints(null);
  }, []);

  const handleClusterListRequest = useCallback((points: MapSightingPoint[]) => {
    setClusterListPoints(points);
    setPopupId(null);
  }, []);

  // Supabase Realtime subscription — triggers viewport refetch on relevant changes
  useEffect(() => {
    if (!activeProjectId) return;

    const channel = supabase
      .channel(`map-sightings-${activeProjectId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "sightings",
          filter: `project_id=eq.${activeProjectId}`,
        },
        () => {
          // Refetch current viewport — no fine-grained patching (Architecture.md §3.6)
          fetchPoints(bboxRef.current, filtersRef.current);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeProjectId, fetchPoints]);

  // Popup detail fetch
  useEffect(() => {
    if (!popupId || !activeProjectId) return;
    let active = true;
    
    const fetchDetail = async () => {
      try {
        const d = await fetchMapSightingDetail(activeProjectId, popupId);
        if (active) setPopupDetail(d as PopupDetail);
      } catch (err) {
        console.error(err);
      } finally {
        if (active) setPopupLoading(false);
      }
    };
    
    fetchDetail();
    
    return () => {
      active = false;
    };
  }, [popupId, activeProjectId]);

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
    }
  };

  const handleLocationPicked = (lat: number, lng: number) => {
    setPickedLocation({ lat, lng });
    setIsPickingLocation(false);
  };

  const memoPoints = useMemo(() => points, [points]);

  if (!activeProjectId) {
    return (
      <div className="flex-1 flex items-center justify-center bg-base">
        <div className="flex flex-col items-center gap-3 text-muted-foreground text-center max-w-xs">
          <MapPin className="h-12 w-12 opacity-30" />
          <p className="font-heading font-semibold text-foreground">No Project Selected</p>
          <p className="text-sm">Select or create a project to view the map.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full bg-base">
      {/* Filter Bar */}
      <div className="flex items-center gap-2 px-4 py-3 bg-white border-b border-border-subtle flex-wrap">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          <MapPin className="h-4 w-4 text-accent-sky shrink-0" />
          <span className="text-sm font-heading font-semibold text-foreground whitespace-nowrap">
            Map View
          </span>
        </div>

        <Input
          className="h-8 text-xs w-36"
          placeholder="Species…"
          value={filters.species}
          onChange={(e) => handleFilterChange("species", e.target.value)}
        />

        <Select
          value={filters.status || "all"}
          onValueChange={(v) => handleFilterChange("status", (v ?? "all") === "all" ? "" : (v ?? ""))}
        >
          <SelectTrigger className="h-8 text-xs w-36">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All statuses</SelectItem>
            <SelectItem value="needs_review">Needs Review</SelectItem>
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
          <SelectTrigger className="h-8 text-xs w-36">
            <SelectValue placeholder="Camera" />
          </SelectTrigger>
          <SelectContent>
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
          <SelectTrigger className="h-8 text-xs w-36">
            <SelectValue placeholder="Location Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Locations</SelectItem>
            <SelectItem value="has_location">Has Location</SelectItem>
            <SelectItem value="no_location">No Location</SelectItem>
          </SelectContent>
        </Select>

        <Input
          type="date"
          className="h-8 text-xs w-36"
          placeholder="From date"
          value={filters.dateFrom}
          onChange={(e) => handleFilterChange("dateFrom", e.target.value)}
        />
        <Input
          type="date"
          className="h-8 text-xs w-36"
          placeholder="To date"
          value={filters.dateTo}
          onChange={(e) => handleFilterChange("dateTo", e.target.value)}
        />

        <Button
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          onClick={() => bbox && fetchPoints(bbox, filters)}
          disabled={loading}
        >
          <RefreshCw className={`h-3.5 w-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </Button>

        <Button
          variant="outline"
          size="sm"
          className="h-8 text-xs"
          onClick={handleGeoJSONExport}
        >
          <Download className="h-3.5 w-3.5 mr-1.5" />
          Export GeoJSON
        </Button>

        <Button
          variant={isPickingLocation ? "default" : "outline"}
          size="sm"
          className={`h-8 text-xs ${isPickingLocation ? "bg-accent-sky text-white border-accent-sky" : ""}`}
          onClick={() => {
            setIsPickingLocation(!isPickingLocation);
            setPickedLocation(null);
          }}
          title="Click on the map to select a location for manual override"
        >
          <Crosshair className="h-3.5 w-3.5 mr-1.5" />
          {isPickingLocation ? "Click map to pick…" : "Pick Location"}
        </Button>
      </div>

      {/* No-location warning banner */}
      {noLocationCount > 0 && (
        <div className="flex items-center gap-2 px-4 py-2 bg-accent-amber/10 border-b border-accent-amber/20 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4 text-accent-amber shrink-0" />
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
            onClick={() => setPickedLocation(null)}
            className="ml-auto text-sky-700 hover:text-sky-900 transition-colors"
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
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
          <BboxWatcher
            onBboxChange={(newBbox) => {
              setBbox(newBbox);
              fetchPoints(newBbox, filtersRef.current);
            }}
          />
          <ZoomTracker onZoomChange={handleZoom} />
          <MarkersLayer
            points={memoPoints}
            zoom={zoom}
            onPopupRequest={handlePopupRequest}
            isPickingLocation={isPickingLocation}
            onLocationPicked={handleLocationPicked}
            onClusterListRequest={handleClusterListRequest}
          />
        </MapContainer>

        {/* Detail Panel */}
        {popupId && (
          <PopupPanel
            detail={popupDetail}
            loading={popupLoading}
            onClose={() => setPopupId(null)}
          />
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
      <div className="px-4 py-2 bg-white border-t border-border-subtle flex items-center gap-4 text-xs text-muted-foreground flex-wrap">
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
        <span className="ml-auto text-xs">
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
