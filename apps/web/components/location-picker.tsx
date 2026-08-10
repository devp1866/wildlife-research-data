"use client";

/**
 * LocationPicker — reusable Leaflet click-to-pick map component.
 *
 * Used by:
 *  - Camera Management page (/cameras) for setting a camera's location
 *  - Map view (map-view.tsx) for manual sighting location override
 *
 * Props:
 *  - value: current { lat, lng } or null
 *  - onChange: called with { lat, lng } when user clicks the map
 *  - onClear: called when user clears the selection
 *  - height: optional CSS height string (default "280px")
 */

import dynamic from "next/dynamic";
import { Crosshair, X } from "lucide-react";

export interface LatLng {
  lat: number;
  lng: number;
}

interface LocationPickerProps {
  value: LatLng | null;
  onChange: (latlng: LatLng) => void;
  onClear?: () => void;
  height?: string;
}

// Leaflet requires browser APIs — must be dynamically imported with ssr: false
const LeafletPicker = dynamic(() => import("./location-picker-inner"), {
  ssr: false,
  loading: () => (
    <div
      className="w-full rounded-lg bg-surface-sunken border border-border-subtle flex items-center justify-center text-muted-foreground text-sm"
      style={{ height: "280px" }}
    >
      Loading map…
    </div>
  ),
});

export function LocationPicker({ value, onChange, onClear, height = "280px" }: LocationPickerProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <Crosshair className="h-3.5 w-3.5 text-accent-sky" />
        <span>Click on the map to set location</span>
        {value && onClear && (
          <button
            type="button"
            onClick={onClear}
            className="ml-auto flex items-center gap-1 text-warning hover:text-warning/80 transition-colors"
          >
            <X className="h-3 w-3" />
            Clear
          </button>
        )}
      </div>

      {value && (
        <p className="text-xs font-mono text-foreground bg-surface-sunken px-2 py-1 rounded border border-border-subtle">
          {value.lat.toFixed(6)}, {value.lng.toFixed(6)}
        </p>
      )}

      <LeafletPicker value={value} onChange={onChange} height={height} />
    </div>
  );
}
