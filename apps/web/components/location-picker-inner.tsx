"use client";

/**
 * LocationPickerInner — the actual Leaflet implementation.
 * Never import this directly; use location-picker.tsx which handles ssr:false.
 */

import { useEffect, useRef } from "react";
import { MapContainer, TileLayer, useMapEvents, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { LatLng } from "./location-picker";

// Fix default icon paths
// eslint-disable-next-line @typescript-eslint/no-explicit-any
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

function ClickHandler({ onChange }: { onChange: (ll: LatLng) => void }) {
  useMapEvents({
    click: (e) => onChange({ lat: e.latlng.lat, lng: e.latlng.lng }),
  });
  return null;
}

function MarkerLayer({ value }: { value: LatLng | null }) {
  const map = useMap();
  const markerRef = useRef<L.Marker | null>(null);

  // We use an imperative marker to avoid react-leaflet Marker's SSR issues
  useEffect(() => {
    if (!map) return;
    if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }
    if (value) {
      const m = L.marker([value.lat, value.lng]).addTo(map);
      markerRef.current = m;
    }
    return () => {
      if (markerRef.current && map) {
        map.removeLayer(markerRef.current);
      }
    };
  }, [value, map]);

  return null;
}

function MapRefCapture({ onReady }: { onReady: (map: L.Map) => void }) {
  const map = useMap();
  useEffect(() => {
    onReady(map);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);
  return null;
}

interface Props {
  value: LatLng | null;
  onChange: (ll: LatLng) => void;
  height: string;
}

export default function LocationPickerInner({ value, onChange, height }: Props) {
  const mapRef = useRef<L.Map | null>(null);

  // Pan to value when it changes externally
  useEffect(() => {
    if (value && mapRef.current) {
      mapRef.current.setView([value.lat, value.lng], Math.max(mapRef.current.getZoom(), 12));
    }
  }, [value]);

  return (
    <MapContainer
      center={value ? [value.lat, value.lng] : [20.5937, 78.9629]}
      zoom={value ? 12 : 5}
      style={{ height, width: "100%", borderRadius: "8px", border: "1px solid var(--border-subtle)" }}
      zoomControl
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <MapRefCapture onReady={(m) => { mapRef.current = m; }} />
      <ClickHandler onChange={onChange} />
      <MarkerLayer value={value} />
    </MapContainer>
  );
}
