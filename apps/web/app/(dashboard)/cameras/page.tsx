"use client";

import { useState, useEffect, useCallback } from "react";
import { useProject } from "@/contexts/ProjectContext";
import {
  fetchCameras, createCamera, updateCamera, deleteCamera,
  Camera,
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
} from "lucide-react";

// ─── Demo badge ──────────────────────────────────────────────────────────────
function DemoBadge() {
  return (
    <Badge className="bg-accent-amber/15 text-accent-amber border border-accent-amber/30 text-[10px] font-semibold px-1.5 py-0 uppercase tracking-wide">
      Demo
    </Badge>
  );
}

// ─── Camera form state ────────────────────────────────────────────────────────
interface FormState {
  name: string;
  location: LatLng | null;
  install_date: string;
  is_demo: boolean;
}

const EMPTY_FORM: FormState = {
  name: "",
  location: null,
  install_date: "",
  is_demo: false,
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

  // Reset form when dialog opens with new initial values
  useEffect(() => {
    // eslint-disable-next-line
    if (open) setForm(initial);
  }, [open, initial]);

  const set = (key: keyof FormState, value: unknown) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-130 max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CameraIcon className="h-4 w-4 text-accent-forest" />
            {title}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {/* Name */}
          <div className="space-y-1.5">
            <Label htmlFor="cam-name">Camera Name <span className="text-warning">*</span></Label>
            <Input
              id="cam-name"
              value={form.name}
              onChange={(e) => set("name", e.target.value)}
              placeholder="e.g. Demo Camera 1 — North Perimeter"
            />
          </div>

          {/* Install date */}
          <div className="space-y-1.5">
            <Label htmlFor="cam-date">Install Date</Label>
            <Input
              id="cam-date"
              type="date"
              value={form.install_date}
              onChange={(e) => set("install_date", e.target.value)}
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
                Placeholder / demo camera — no real field hardware
              </Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                When checked, sightings from this camera will display a
                &ldquo;Demo&rdquo; badge so demo data is never confused with
                real production sightings.
              </p>
            </div>
          </div>

          {/* Location picker */}
          <div className="space-y-1.5">
            <Label>
              Location
              <span className="ml-2 text-xs text-muted-foreground font-normal">
                (approximate is fine — use a general area, not fabricated precision)
              </span>
            </Label>
            <LocationPicker
              value={form.location}
              onChange={(ll) => set("location", ll)}
              onClear={() => set("location", null)}
              height="240px"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            onClick={() => onSave(form)}
            disabled={saving || !form.name.trim()}
            className="bg-accent-forest text-white"
          >
            {saving ? "Saving…" : "Save Camera"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── Main Cameras Page ────────────────────────────────────────────────────────
export default function CamerasPage() {
  const { activeProjectId } = useProject();

  const [cameras, setCameras] = useState<Camera[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Create dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);

  // Edit dialog
  const [editTarget, setEditTarget] = useState<Camera | null>(null);
  const [editing, setEditing] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<Camera | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadCameras = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCameras(activeProjectId);
      setCameras(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load cameras");
    } finally {
      setLoading(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    // eslint-disable-next-line
    loadCameras();
  }, [loadCameras]);

  const handleCreate = async (form: FormState) => {
    if (!activeProjectId) return;
    setCreating(true);
    try {
      await createCamera(activeProjectId, {
        name: form.name,
        location: form.location,
        install_date: form.install_date || null,
        is_demo: form.is_demo,
      });
      toast.success(`Camera "${form.name}" created`);
      setCreateOpen(false);
      loadCameras();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create camera");
    } finally {
      setCreating(false);
    }
  };

  const handleEdit = async (form: FormState) => {
    if (!activeProjectId || !editTarget) return;
    setEditing(true);
    try {
      await updateCamera(activeProjectId, editTarget.id, {
        name: form.name,
        location: form.location,
        install_date: form.install_date || null,
        is_demo: form.is_demo,
      });
      toast.success(`Camera "${form.name}" updated`);
      setEditTarget(null);
      loadCameras();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update camera");
    } finally {
      setEditing(false);
    }
  };

  const handleDelete = async () => {
    if (!activeProjectId || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteCamera(activeProjectId, deleteTarget.id);
      toast.success(`Camera "${deleteTarget.name}" deleted`);
      setDeleteTarget(null);
      loadCameras();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete camera");
    } finally {
      setDeleting(false);
    }
  };

  // Build initial form state from an existing camera for editing
  const cameraToForm = (c: Camera): FormState => ({
    name: c.name,
    location: c.location?.coordinates
      ? { lat: c.location.coordinates[1], lng: c.location.coordinates[0] }
      : null,
    install_date: c.install_date
      ? c.install_date.split("T")[0]
      : "",
    is_demo: c.is_demo,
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

  return (
    <div className="flex flex-col h-full bg-base">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 bg-white border-b border-border-subtle">
        <div className="flex items-center gap-3">
          <CameraIcon className="h-5 w-5 text-accent-forest" />
          <h1 className="font-heading font-semibold text-lg text-foreground">Cameras</h1>
          {cameras.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {cameras.length} registered
            </span>
          )}
        </div>
        <Button
          size="sm"
          className="bg-accent-forest text-white"
          onClick={() => setCreateOpen(true)}
        >
          <Plus className="h-4 w-4 mr-1.5" />
          Register Camera
        </Button>
      </div>

      {/* Body */}
      <ScrollArea className="flex-1">
        <div className="p-6">
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="border border-border-subtle rounded-xl p-4 animate-pulse space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="h-10 w-10 rounded-lg bg-surface-sunken" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 bg-surface-sunken rounded w-2/3" />
                      <div className="h-2.5 bg-surface-sunken rounded w-1/3" />
                    </div>
                  </div>
                  <div className="h-2 bg-surface-sunken rounded w-full" />
                  <div className="h-2 bg-surface-sunken rounded w-4/5" />
                  <div className="flex gap-2 pt-1">
                    <div className="h-7 bg-surface-sunken rounded flex-1" />
                    <div className="h-7 bg-surface-sunken rounded w-8" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="flex items-center gap-2 text-warning bg-warning/10 border border-warning/20 rounded-lg p-4">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span className="text-sm">{error}</span>
            </div>
          ) : cameras.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-20 text-center text-muted-foreground">
              <CameraIcon className="h-14 w-14 opacity-20" />
              <div>
                <p className="font-semibold text-foreground">No cameras registered</p>
                <p className="text-sm mt-1 max-w-sm">
                  Register a camera to associate uploaded images with a physical
                  location. Sightings inherit the camera&apos;s GPS coordinates
                  automatically at upload time.
                </p>
              </div>
              <Button
                size="sm"
                className="bg-accent-forest text-white mt-2"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-4 w-4 mr-1.5" />
                Register First Camera
              </Button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {cameras.map((cam) => {
                const hasLocation = !!cam.location?.coordinates;
                const lat = hasLocation ? cam.location!.coordinates[1] : null;
                const lng = hasLocation ? cam.location!.coordinates[0] : null;

                return (
                  <div
                    key={cam.id}
                    className="bg-white rounded-xl border border-border-subtle p-4 space-y-3 shadow-sm hover:shadow-md transition-shadow"
                  >
                    {/* Name + demo badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <CameraIcon className="h-4 w-4 text-accent-forest shrink-0" />
                        <span className="font-medium text-sm text-foreground truncate">
                          {cam.name}
                        </span>
                      </div>
                      {cam.is_demo && <DemoBadge />}
                    </div>

                    {/* Location */}
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      {hasLocation ? (
                        <span className="font-mono">
                          {lat!.toFixed(4)}, {lng!.toFixed(4)}
                        </span>
                      ) : (
                        <span className="italic">No location set</span>
                      )}
                    </div>

                    {/* Install date */}
                    {cam.install_date && (
                      <p className="text-xs text-muted-foreground">
                        Installed:{" "}
                        {new Date(cam.install_date).toLocaleDateString()}
                      </p>
                    )}

                    {/* Actions */}
                    <div className="flex items-center gap-2 pt-1 border-t border-border-subtle">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={() => setEditTarget(cam)}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" />
                        Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 text-xs text-warning hover:text-warning/80 hover:bg-warning/10 ml-auto"
                        onClick={() => setDeleteTarget(cam)}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        Delete
                      </Button>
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
        title="Register New Camera"
        initial={EMPTY_FORM}
        saving={creating}
        onSave={handleCreate}
        onClose={() => setCreateOpen(false)}
      />

      {/* Edit dialog */}
      <CameraFormDialog
        open={!!editTarget}
        title="Edit Camera"
        initial={editTarget ? cameraToForm(editTarget) : EMPTY_FORM}
        saving={editing}
        onSave={handleEdit}
        onClose={() => setEditTarget(null)}
      />

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o: boolean) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Camera?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>{deleteTarget?.name}</strong> will be removed.
              {deleteTarget?.is_demo && (
                <span className="block mt-1 text-accent-amber">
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
              className="bg-warning text-white"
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
