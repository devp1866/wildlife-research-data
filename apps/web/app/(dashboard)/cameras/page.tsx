"use client";

import { useState, useEffect, useCallback } from "react";
import { useProject } from "@/contexts/ProjectContext";
import {
  fetchCameras, createCamera, updateCamera, deleteCamera,
  fetchFleetHealth, logCameraMaintenance, fetchCameraMaintenanceLogs,
  Camera, CameraHealthMetrics, FleetHealthOverview, CameraMaintenanceLog,
} from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { LocationPicker, LatLng } from "@/components/location-picker";
import { toast } from "sonner";
import {
  Camera as CameraIcon, Plus, Pencil, Trash2, MapPin, AlertTriangle,
  Battery, HardDrive, Wrench, History, CheckCircle2, Clock,
  ShieldAlert, Sparkles
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

// ─── Demo badge ──────────────────────────────────────────────────────────────
function DemoBadge() {
  return (
    <Badge className="bg-accent-amber/15 text-accent-amber-text border border-accent-amber/30 text-[10px] font-semibold px-1.5 py-0 uppercase tracking-wide">
      Demo
    </Badge>
  );
}

// ─── Camera form state ────────────────────────────────────────────────────────
interface FormState {
  name: string;
  location: LatLng | null;
  install_date: string;
  timezone: string;
  is_demo: boolean;
  battery_type: 'Lithium' | 'Alkaline' | 'NiMH';
  sd_card_capacity_gb: number;
  maintenance_interval_days: number;
  hardware_notes: string;
}

const getBrowserTimezone = (): string => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

const EMPTY_FORM: FormState = {
  name: "",
  location: null,
  install_date: "",
  timezone: getBrowserTimezone(),
  is_demo: false,
  battery_type: "Lithium",
  sd_card_capacity_gb: 32,
  maintenance_interval_days: 60,
  hardware_notes: "",
};

// ─── Camera form dialog ────────────────────────────────────────────────────────
function CameraFormDialog({
  open,
  title,
  initial,
  saving,
  onSave,
  onClose,
}: {
  open: boolean;
  title: string;
  initial: FormState;
  saving: boolean;
  onSave: (form: FormState) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<FormState>(initial);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => {
        setForm(initial);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [open, initial]);

  const set = (key: keyof FormState, value: unknown) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CameraIcon className="h-4 w-4 text-accent-forest" />
            {title}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Name */}
          <div className="space-y-1.5">
            <Label htmlFor="cam-name">Camera Station Name <span className="text-warning">*</span></Label>
            <Input
              id="cam-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="e.g. Station Alpha — Riverbed Corridor"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* Install date */}
            <div className="space-y-1.5">
              <Label htmlFor="cam-date">Deployment Date</Label>
              <Input
                id="cam-date"
                type="date"
                value={form.install_date}
                onChange={(e) => set("install_date", e.target.value)}
              />
            </div>

            {/* Battery Chemistry */}
            <div className="space-y-1.5">
              <Label>Battery Chemistry (Passive Depletion)</Label>
              <Select
                value={form.battery_type}
                onValueChange={(val) => set("battery_type", val)}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Select battery type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Lithium">Lithium (8x AA ~20,000 photos)</SelectItem>
                  <SelectItem value="Alkaline">Alkaline (8x AA ~8,000 photos)</SelectItem>
                  <SelectItem value="NiMH">Rechargeable NiMH (~12,000 photos)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* SD Capacity */}
            <div className="space-y-1.5">
              <Label>SD Card Capacity</Label>
              <Select
                value={String(form.sd_card_capacity_gb)}
                onValueChange={(val) => set("sd_card_capacity_gb", Number(val))}
              >
                <SelectTrigger className="h-9">
                  <SelectValue placeholder="Capacity" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="16">16 GB (~3,800 Photos)</SelectItem>
                  <SelectItem value="32">32 GB (~7,600 Photos)</SelectItem>
                  <SelectItem value="64">64 GB (~15,200 Photos)</SelectItem>
                  <SelectItem value="128">128 GB (~30,400 Photos)</SelectItem>
                  <SelectItem value="256">256 GB (~60,800 Photos)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Service Interval */}
            <div className="space-y-1.5">
              <Label htmlFor="cam-interval">Service Schedule (Days)</Label>
              <Input
                id="cam-interval"
                type="number"
                min="7"
                max="365"
                value={form.maintenance_interval_days}
                onChange={(e) => set("maintenance_interval_days", Number(e.target.value))}
                placeholder="60"
              />
            </div>
          </div>

          {/* Hardware notes */}
          <div className="space-y-1.5">
            <Label htmlFor="cam-timezone">Camera Timezone (IANA)</Label>
            <Input
              id="cam-timezone"
              value={form.timezone}
              onChange={(e) => set("timezone", e.target.value)}
              placeholder="e.g. Asia/Kolkata or UTC"
              className="font-mono text-xs"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="cam-notes">Hardware & Security Notes</Label>
            <Input
              id="cam-notes"
              value={form.hardware_notes}
              onChange={(e) => set("hardware_notes", e.target.value)}
              placeholder="e.g. Master lock key #4, Python cable on pine tree, solar shield installed"
            />
          </div>

          {/* is_demo */}
          <div className="flex items-start gap-3 p-3 bg-accent-amber/5 border border-accent-amber/20 rounded-lg">
            <Checkbox
              id="cam-demo"
              checked={form.is_demo}
              onCheckedChange={(v) => set("is_demo", Boolean(v))}
              className="mt-0.5"
            />
            <div>
              <Label htmlFor="cam-demo" className="text-sm font-medium cursor-pointer">
                Placeholder / synthetic camera — no real field hardware
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                Displays a &ldquo;Demo&rdquo; badge so sample data is never confused with verified scientific deployments.
              </p>
            </div>
          </div>

          {/* Location picker */}
          <div className="space-y-1.5">
            <Label>
              Station Geographic Location
              <span className="ml-2 text-xs text-muted-foreground font-normal">
                (GPS coordinates for spatial tracking and Camtrap DP export)
              </span>
            </Label>
            <LocationPicker
              value={form.location}
              onChange={(loc) => set("location", loc)}
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            className="bg-accent-forest text-white"
            onClick={() => onSave(form)}
            disabled={saving || !form.name.trim()}
          >
            {saving ? "Saving…" : "Save Station"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Maintenance Modal ───────────────────────────────────────────────────────
function MaintenanceModal({
  open,
  camera,
  saving,
  onSave,
  onClose,
}: {
  open: boolean;
  camera: Camera | null;
  saving: boolean;
  onSave: (payload: {
    action_type: 'battery_change' | 'sd_swap' | 'lens_cleaning' | 'relocation' | 'general_inspection';
    battery_type?: 'Lithium' | 'Alkaline' | 'NiMH';
    notes?: string;
  }) => void;
  onClose: () => void;
}) {
  const [actionType, setActionType] = useState<'battery_change' | 'sd_swap' | 'lens_cleaning' | 'relocation' | 'general_inspection'>('battery_change');
  const [batteryType, setBatteryType] = useState<'Lithium' | 'Alkaline' | 'NiMH'>('Lithium');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (camera && open) {
      const timer = setTimeout(() => {
        setBatteryType(camera.battery_type || 'Lithium');
        setNotes('');
        setActionType('battery_change');
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [camera, open]);

  if (!camera) return null;

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-foreground">
            <Wrench className="h-4 w-4 text-accent-forest" />
            Log Field Maintenance: {camera.name}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label>Action Performed</Label>
            <Select
              value={actionType}
              onValueChange={(v) => setActionType(v as typeof actionType)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="battery_change">Battery Replacement (Reset Depletion)</SelectItem>
                <SelectItem value="sd_swap">SD Card Swap (Reset Storage Counter)</SelectItem>
                <SelectItem value="lens_cleaning">Lens &amp; PIR Sensor Cleaning</SelectItem>
                <SelectItem value="general_inspection">Routine Station Check</SelectItem>
                <SelectItem value="relocation">Station Re-positioning</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {actionType === 'battery_change' && (
            <div className="space-y-1.5 p-3 rounded-lg bg-surface-sunken border border-border-subtle">
              <Label>New Battery Installed</Label>
              <Select
                value={batteryType}
                onValueChange={(v) => setBatteryType(v as typeof batteryType)}
              >
                <SelectTrigger className="h-9 mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Lithium">Energizer Ultimate Lithium AA (8-cell standard)</SelectItem>
                  <SelectItem value="Alkaline">Standard Alkaline AA (8-cell)</SelectItem>
                  <SelectItem value="NiMH">High-capacity Rechargeable NiMH</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-[11px] text-muted-foreground mt-1">
                Resets passive chemistry depletion curve and resets install date to today.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="maint-notes">Field Notes & Observations</Label>
            <Textarea
              id="maint-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Swapped SanDisk 32GB #12 for #13. Cleaned mud off PIR fresnel lens. Tree strap secure."
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            className="bg-accent-forest text-white"
            disabled={saving}
            onClick={() => onSave({ action_type: actionType, battery_type: batteryType, notes })}
          >
            {saving ? "Saving..." : "Record Service Entry"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Service History Modal ───────────────────────────────────────────────────
function ServiceHistoryModal({
  open,
  camera,
  onClose,
}: {
  open: boolean;
  camera: Camera | null;
  onClose: () => void;
}) {
  const { activeProjectId } = useProject();
  const [logs, setLogs] = useState<CameraMaintenanceLog[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (open && camera && activeProjectId) {
      let ignore = false;
      const timer = setTimeout(() => {
        if (ignore) return;
        setLoading(true);
        fetchCameraMaintenanceLogs(activeProjectId, camera.id)
          .then((data) => {
            if (!ignore) setLogs(data);
          })
          .catch(() => {
            if (!ignore) setLogs([]);
          })
          .finally(() => {
            if (!ignore) setLoading(false);
          });
      }, 0);
      return () => {
        ignore = true;
        clearTimeout(timer);
      };
    }
  }, [open, camera, activeProjectId]);

  if (!camera) return null;

  const actionLabels: Record<string, { label: string; icon: React.ComponentType<{ className?: string }>; color: string }> = {
    battery_change: { label: 'Battery Replaced', icon: Battery, color: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20' },
    sd_swap: { label: 'SD Card Swapped', icon: HardDrive, color: 'text-sky-500 bg-sky-500/10 border-sky-500/20' },
    lens_cleaning: { label: 'Lens Cleaned', icon: Sparkles, color: 'text-amber-500 bg-amber-500/10 border-amber-500/20' },
    general_inspection: { label: 'Routine Check', icon: CheckCircle2, color: 'text-purple-500 bg-purple-500/10 border-purple-500/20' },
    relocation: { label: 'Relocated', icon: MapPin, color: 'text-blue-500 bg-blue-500/10 border-blue-500/20' },
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4 text-accent-forest" />
            Service History: {camera.name}
          </DialogTitle>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-1">
          {loading ? (
            <div className="py-12 text-center text-sm text-muted-foreground animate-pulse">
              Loading station maintenance history…
            </div>
          ) : logs.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground space-y-2">
              <Wrench className="h-8 w-8 mx-auto opacity-30 text-muted-foreground" />
              <p>No field maintenance logged yet for this station.</p>
              <p className="text-xs">Use &ldquo;Log Maintenance&rdquo; when servicing batteries, SD cards, or hardware.</p>
            </div>
          ) : (
            <div className="relative pl-6 space-y-4 before:absolute before:left-2 before:top-2 before:bottom-2 before:w-0.5 before:bg-border-subtle">
              {logs.map((log) => {
                const conf = actionLabels[log.action_type] || { label: log.action_type, icon: Wrench, color: 'text-muted-foreground bg-surface-sunken' };
                const IconComponent = conf.icon;
                return (
                  <div key={log.id} className="relative space-y-1">
                    <div className="absolute -left-6 top-1 w-4 h-4 rounded-full bg-white border border-border-subtle flex items-center justify-center">
                      <div className="w-1.5 h-1.5 rounded-full bg-accent-forest" />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className={`inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full border ${conf.color}`}>
                        <IconComponent className="w-3 h-3" /> {conf.label}
                      </span>
                      <span className="text-[11px] text-muted-foreground">
                        {new Date(log.performed_at).toLocaleDateString()} {new Date(log.performed_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-xs text-foreground font-medium">
                      By: <span className="text-muted-foreground font-normal">{log.performed_by_name || 'Field Researcher'}</span>
                    </p>
                    {log.notes && (
                      <p className="text-xs text-muted-foreground bg-surface-sunken p-2 rounded-md border border-border-subtle/50">
                        {log.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Cameras page ────────────────────────────────────────────────────────
export default function CamerasPage() {
  const { activeProjectId } = useProject();
  const [cameras, setCameras] = useState<Camera[]>([]);
  const [fleetHealth, setFleetHealth] = useState<FleetHealthOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dialogs
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [editTarget, setEditTarget] = useState<Camera | null>(null);
  const [editing, setEditing] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Camera | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Phase 3 Maintenance Dialogs
  const [maintTarget, setMaintTarget] = useState<Camera | null>(null);
  const [maintSaving, setMaintSaving] = useState(false);
  const [historyTarget, setHistoryTarget] = useState<Camera | null>(null);

  const loadData = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    setError(null);
    try {
      const [cams, health] = await Promise.all([
        fetchCameras(activeProjectId),
        fetchFleetHealth(activeProjectId).catch(() => null),
      ]);
      setCameras(cams);
      setFleetHealth(health);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load cameras");
    } finally {
      setLoading(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadData();
    }, 0);
    return () => clearTimeout(timer);
  }, [loadData]);

  // Create
  const handleCreate = async (form: FormState) => {
    if (!activeProjectId) return;
    setCreating(true);
    try {
      await createCamera(activeProjectId, {
        name: form.name.trim(),
        location: form.location,
        install_date: form.install_date || null,
        timezone: form.timezone.trim() || null,
        is_demo: form.is_demo,
        battery_type: form.battery_type,
        sd_card_capacity_gb: form.sd_card_capacity_gb,
        maintenance_interval_days: form.maintenance_interval_days,
        hardware_notes: form.hardware_notes || null,
      });
      toast.success(`Camera station "${form.name.trim()}" registered`);
      setCreateOpen(false);
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to register camera");
    } finally {
      setCreating(false);
    }
  };

  // Edit
  const handleEdit = async (form: FormState) => {
    if (!activeProjectId || !editTarget) return;
    setEditing(true);
    try {
      await updateCamera(activeProjectId, editTarget.id, {
        name: form.name.trim(),
        location: form.location,
        install_date: form.install_date || null,
        timezone: form.timezone.trim() || null,
        is_demo: form.is_demo,
        battery_type: form.battery_type,
        sd_card_capacity_gb: form.sd_card_capacity_gb,
        maintenance_interval_days: form.maintenance_interval_days,
        hardware_notes: form.hardware_notes || null,
      });
      toast.success(`Camera station "${form.name.trim()}" updated`);
      setEditTarget(null);
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update camera");
    } finally {
      setEditing(false);
    }
  };

  // Delete
  const handleDelete = async () => {
    if (!activeProjectId || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteCamera(activeProjectId, deleteTarget.id);
      toast.success(`Camera "${deleteTarget.name}" deleted`);
      setDeleteTarget(null);
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete camera");
    } finally {
      setDeleting(false);
    }
  };

  // Maintenance Submit
  const handleLogMaintenance = async (payload: {
    action_type: 'battery_change' | 'sd_swap' | 'lens_cleaning' | 'relocation' | 'general_inspection';
    battery_type?: 'Lithium' | 'Alkaline' | 'NiMH';
    notes?: string;
  }) => {
    if (!activeProjectId || !maintTarget) return;
    setMaintSaving(true);
    try {
      await logCameraMaintenance(activeProjectId, maintTarget.id, payload);
      toast.success(`Maintenance entry recorded for "${maintTarget.name}"`);
      setMaintTarget(null);
      loadData();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record maintenance");
    } finally {
      setMaintSaving(false);
    }
  };

  const cameraToForm = (c: Camera): FormState => ({
    name: c.name,
    location: c.location?.coordinates
      ? { lat: c.location.coordinates[1], lng: c.location.coordinates[0] }
      : null,
    install_date: c.install_date ? c.install_date.split("T")[0] : "",
    timezone: c.timezone || getBrowserTimezone(),
    is_demo: c.is_demo,
    battery_type: c.battery_type || "Lithium",
    sd_card_capacity_gb: c.sd_card_capacity_gb || 32,
    maintenance_interval_days: c.maintenance_interval_days || 60,
    hardware_notes: c.hardware_notes || "",
  });

  if (!activeProjectId) {
    return (
      <div className="flex-1 flex items-center justify-center bg-base">
        <div className="flex flex-col items-center gap-3 text-muted-foreground text-center max-w-xs">
          <CameraIcon className="h-12 w-12 opacity-30" />
          <p className="font-heading font-semibold text-foreground">No Project Selected</p>
          <p className="text-sm">Select or create a project to manage cameras.</p>
        </div>
      </div>
    );
  }

  // Map station health lookup
  const stationHealthMap = new Map<string, CameraHealthMetrics>();
  fleetHealth?.stations?.forEach(s => stationHealthMap.set(s.camera_id, s));

  return (
    <div className="flex flex-col h-full bg-base">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 sm:px-6 py-4 bg-surface border-b border-border-subtle">
        <div className="flex items-center gap-3 min-w-0">
          <CameraIcon className="h-5 w-5 text-accent-forest shrink-0" />
          <div className="min-w-0">
            <h1 className="font-heading font-semibold text-lg text-foreground">Camera Stations</h1>
            <p className="text-xs text-muted-foreground">
              Offline Station Telemetry &amp; Passive Lifecycle Maintenance
            </p>
          </div>
        </div>
        <Button
          size="sm"
          className="bg-accent-forest hover:bg-canopy-mid text-white shrink-0 self-start sm:self-auto"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Register Camera Station
        </Button>
      </div>

      {/* Body */}
      <ScrollArea className="flex-1">
        <div className="p-4 sm:p-6 space-y-6">
          {/* Phase 3: Fleet Telemetry Health Ribbon */}
          {fleetHealth && fleetHealth.total_stations > 0 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                {/* Metric 1: Total Stations */}
                <div className="p-3.5 bg-surface rounded-md border border-border-subtle shadow-xs">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Active Stations</span>
                    <CameraIcon className="h-4 w-4 text-accent-forest" />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-mono tabular-nums font-bold text-foreground">
                      {fleetHealth.total_stations}
                    </span>
                    <span className="text-[11px] text-muted-foreground font-medium">deployed</span>
                  </div>
                  <div className="mt-2 text-[11px] text-muted-foreground flex items-center gap-1 flex-wrap">
                    <span className="w-1.5 h-1.5 rounded-full bg-accent-forest" />
                    <span>{fleetHealth.healthy_count} healthy</span>
                    {fleetHealth.due_soon_count > 0 && (
                      <span className="text-accent-amber-text">&middot; {fleetHealth.due_soon_count} due soon</span>
                    )}
                  </div>
                </div>

                {/* Metric 2: Average Battery Health */}
                <div className="p-3.5 bg-surface rounded-md border border-border-subtle shadow-xs">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Fleet Avg Battery</span>
                    <Battery className={`h-4 w-4 ${fleetHealth.average_battery_percent > 40 ? 'text-accent-forest' : fleetHealth.average_battery_percent > 20 ? 'text-accent-amber-text' : 'text-accent-rust'}`} />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-mono tabular-nums font-bold text-foreground">
                      {fleetHealth.average_battery_percent}%
                    </span>
                    <span className="text-[11px] text-muted-foreground font-medium">chemistry capacity</span>
                  </div>
                  <div className="mt-2 w-full bg-surface-sunken h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        fleetHealth.average_battery_percent > 40 ? 'bg-accent-forest' : fleetHealth.average_battery_percent > 20 ? 'bg-accent-amber' : 'bg-accent-rust'
                      }`}
                      style={{ width: `${fleetHealth.average_battery_percent}%` }}
                    />
                  </div>
                </div>

                {/* Metric 3: Fleet SD Storage */}
                <div className="p-3.5 bg-surface rounded-md border border-border-subtle shadow-xs">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>SD Storage Fill</span>
                    <HardDrive className="h-4 w-4 text-accent-sky" />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className="text-2xl font-mono tabular-nums font-bold text-foreground">
                      {fleetHealth.total_storage_used_gb} <span className="text-xs font-normal text-muted-foreground">GB</span>
                    </span>
                    <span className="text-[11px] text-muted-foreground font-mono">/ {fleetHealth.total_storage_capacity_gb} GB</span>
                  </div>
                  <div className="mt-2 w-full bg-surface-sunken h-1.5 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${fleetHealth.storage_used_percent > 85 ? 'bg-accent-rust' : fleetHealth.storage_used_percent > 65 ? 'bg-accent-amber' : 'bg-accent-sky'}`}
                      style={{ width: `${Math.min(100, fleetHealth.storage_used_percent)}%` }}
                    />
                  </div>
                </div>

                {/* Metric 4: Service Schedule */}
                <div className="p-3.5 bg-surface rounded-md border border-border-subtle shadow-xs">
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span>Service Schedule</span>
                    <Clock className="h-4 w-4 text-accent-forest" />
                  </div>
                  <div className="mt-1.5 flex items-baseline gap-2">
                    <span className={`text-xl font-heading font-bold ${fleetHealth.overdue_count > 0 ? 'text-accent-rust' : 'text-accent-forest'}`}>
                      {fleetHealth.overdue_count > 0 ? `${fleetHealth.overdue_count} Overdue` : 'All On Schedule'}
                    </span>
                  </div>
                  <div className="mt-2 text-[11px] text-muted-foreground flex items-center gap-1">
                    <Wrench className="w-3 h-3 text-muted-foreground" />
                    <span>60-day patrol cycle</span>
                  </div>
                </div>
              </div>

              {/* Critical Alerts Banner */}
              {fleetHealth.alerts.length > 0 && (
                <div className="p-3.5 rounded-md border border-accent-amber/30 bg-accent-amber/6 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-accent-amber-text">
                    <ShieldAlert className="h-4 w-4" />
                    <span>Station Maintenance Alerts ({fleetHealth.alerts.length})</span>
                  </div>
                  <div className="space-y-1.5">
                    {fleetHealth.alerts.slice(0, 3).map((alert, idx) => (
                      <div key={idx} className="flex items-center justify-between text-xs text-foreground bg-surface p-2 rounded-md border border-border-subtle gap-2">
                        <span className="font-medium text-accent-forest shrink-0">{alert.camera_name}:</span>
                        <span className="text-muted-foreground flex-1 truncate">{alert.message}</span>
                        <Badge variant="outline" className={`text-[10px] uppercase font-bold shrink-0 ${alert.severity === 'critical' ? 'text-accent-rust border-accent-rust/30 bg-accent-rust/8' : 'text-accent-amber-text border-accent-amber/30 bg-accent-amber/10'}`}>
                          {alert.severity}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Grid or states */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="border border-border-subtle rounded-xl p-4 animate-pulse space-y-3 bg-white">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-lg bg-surface-sunken" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 bg-surface-sunken rounded w-2/3" />
                      <div className="h-2.5 bg-surface-sunken rounded w-1/3" />
                    </div>
                  </div>
                  <div className="h-2 bg-surface-sunken rounded w-full" />
                  <div className="h-2 bg-surface-sunken rounded w-4/5" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div role="alert" className="flex items-center gap-2 text-error bg-error/10 border border-error/25 rounded-md p-4">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="text-sm">{error}</span>
            </div>
          ) : cameras.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-16 px-4 text-center text-muted-foreground bg-surface bg-topo-pattern border border-dashed border-border-subtle rounded-md">
              <CameraIcon className="h-12 w-12 opacity-25" />
              <div>
                <p className="font-heading font-semibold text-foreground">No camera stations registered</p>
                <p className="text-sm mt-1 max-w-sm">
                  Register autonomous camera stations to track battery health, SD card storage, and scheduled service visits.
                </p>
              </div>
              <Button
                size="sm"
                className="bg-accent-forest hover:bg-canopy-mid text-white mt-1"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                Register First Camera Station
              </Button>
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {cameras.map((cam) => {
                const hasLocation = !!cam.location?.coordinates;
                const lat = hasLocation ? cam.location!.coordinates[1] : null;
                const lng = hasLocation ? cam.location!.coordinates[0] : null;
                const health = stationHealthMap.get(cam.id);

                return (
                  <div
                    key={cam.id}
                    className="bg-surface rounded-md border border-border-subtle p-4 space-y-3 shadow-xs hover:shadow-sm transition-shadow flex flex-col justify-between"
                  >
                    <div>
                      {/* Name + Status badge */}
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <CameraIcon className="h-4 w-4 text-accent-forest shrink-0" />
                          <span className="font-heading font-semibold text-sm text-foreground truncate">
                            {cam.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {cam.is_demo && <DemoBadge />}
                          {health && (
                            <Badge className={`text-[10px] px-2 py-0.5 border-none ${
                              health.service_status === 'overdue'
                                ? 'bg-accent-rust text-white'
                                : health.service_status === 'due_soon'
                                ? 'bg-accent-amber-text text-white'
                                : 'bg-accent-forest text-white'
                            }`}>
                              {health.service_status === 'overdue'
                                ? `Overdue ${Math.abs(health.days_until_due)}d`
                                : health.service_status === 'due_soon'
                                ? `Due in ${health.days_until_due}d`
                                : 'Service Healthy'}
                            </Badge>
                          )}
                        </div>
                      </div>

                      {/* Location */}
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-2">
                        <MapPin className="h-3.5 w-3.5 shrink-0" />
                        {hasLocation ? (
                          <span className="font-mono text-[11px]">
                            {lat!.toFixed(4)}, {lng!.toFixed(4)}
                          </span>
                        ) : (
                          <span className="italic text-[11px]">No GPS coordinates set</span>
                        )}
                      </div>

                      {/* Hardware Notes if any */}
                      {cam.hardware_notes && (
                        <p className="text-[11px] text-muted-foreground bg-surface-sunken p-2 rounded-md border border-border-subtle/50 mt-2 line-clamp-2">
                          {cam.hardware_notes}
                        </p>
                      )}

                      {/* Phase 3: Telemetry Gauges */}
                      {health && (
                        <div className="space-y-2.5 pt-3 mt-3 border-t border-border-subtle">
                          {/* Battery */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="flex items-center gap-1 text-muted-foreground">
                                <Battery className="w-3.5 h-3.5" /> Battery ({health.battery_type})
                              </span>
                              <span className={`font-mono font-semibold ${
                                health.battery_percent > 40 ? 'text-accent-forest' : health.battery_percent > 20 ? 'text-accent-amber-text' : 'text-accent-rust'
                              }`}>
                                {health.battery_percent}%
                              </span>
                            </div>
                            <div className="w-full bg-surface-sunken h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  health.battery_percent > 40 ? 'bg-accent-forest' : health.battery_percent > 20 ? 'bg-accent-amber' : 'bg-accent-rust'
                                }`}
                                style={{ width: `${health.battery_percent}%` }}
                              />
                            </div>
                          </div>

                          {/* SD Card Storage */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="flex items-center gap-1 text-muted-foreground">
                                <HardDrive className="w-3.5 h-3.5" /> SD Card ({health.sd_card_capacity_gb}GB)
                              </span>
                              <span className="font-mono text-muted-foreground text-[11px]">
                                {health.storage_used_gb} GB ({health.storage_used_percent}%)
                              </span>
                            </div>
                            <div className="w-full bg-surface-sunken h-1.5 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  health.storage_used_percent > 85 ? 'bg-rose-500' : health.storage_used_percent > 65 ? 'bg-amber-500' : 'bg-sky-500'
                                }`}
                                style={{ width: `${Math.min(100, health.storage_used_percent)}%` }}
                              />
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    <div className="pt-3 border-t border-border-subtle flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs flex-1 bg-surface-sunken hover:bg-accent-forest/10 hover:text-accent-forest"
                          onClick={() => setMaintTarget(cam)}
                        >
                          <Wrench className="h-3 w-3 mr-1" />
                          Log Service
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 text-xs px-2.5"
                          aria-label={`Service history for ${cam.name}`}
                          title="Service History"
                          onClick={() => setHistoryTarget(cam)}
                        >
                          <History className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs px-2"
                          aria-label={`Edit ${cam.name}`}
                          title="Edit camera"
                          onClick={() => setEditTarget(cam)}
                        >
                          <Pencil className="h-3 w-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 text-xs px-2 text-accent-rust hover:text-accent-rust hover:bg-accent-rust/10"
                          aria-label={`Delete ${cam.name}`}
                          title="Delete camera"
                          onClick={() => setDeleteTarget(cam)}
                        >
                          <Trash2 className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </ScrollArea>

      {/* Create dialog */}
      <CameraFormDialog
        open={createOpen}
        title="Register New Camera Station"
        initial={EMPTY_FORM}
        saving={creating}
        onSave={handleCreate}
        onClose={() => setCreateOpen(false)}
      />

      {/* Edit dialog */}
      <CameraFormDialog
        open={!!editTarget}
        title="Edit Camera Station"
        initial={editTarget ? cameraToForm(editTarget) : EMPTY_FORM}
        saving={editing}
        onSave={handleEdit}
        onClose={() => setEditTarget(null)}
      />

      {/* Maintenance Dialog */}
      <MaintenanceModal
        open={!!maintTarget}
        camera={maintTarget}
        saving={maintSaving}
        onSave={handleLogMaintenance}
        onClose={() => setMaintTarget(null)}
      />

      {/* Service History Modal */}
      <ServiceHistoryModal
        open={!!historyTarget}
        camera={historyTarget}
        onClose={() => setHistoryTarget(null)}
      />

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o: boolean) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Camera Station?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>{deleteTarget?.name}</strong> will be removed.
              {deleteTarget?.is_demo && (
                <span className="block mt-1 text-accent-amber-text">
                  This is a demo camera — its sightings will remain but will no
                  longer be linked to any camera.
                </span>
              )}
              <span className="block mt-2">
                Existing sightings linked to this camera will have their{" "}
                <code>camera_id</code> set to NULL automatically (existing
                location data is preserved).
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-accent-rust hover:bg-accent-rust/90 text-white"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
