"use client";

import dynamic from "next/dynamic";
import { Suspense } from "react";

// Leaflet must be loaded client-side only (it accesses window/document)
const MapView = dynamic(() => import("./map-view"), {
  ssr: false,
  loading: () => (
    <div className="flex-1 flex items-center justify-center bg-base">
      <div className="flex flex-col items-center gap-3 text-muted-foreground">
        <div className="h-10 w-10 rounded-full border-4 border-accent-forest border-t-transparent animate-spin" />
        <span className="text-sm font-medium">Loading map…</span>
      </div>
    </div>
  ),
});

export default function MapPage() {
  return (
    <Suspense>
      <MapView />
    </Suspense>
  );
}
