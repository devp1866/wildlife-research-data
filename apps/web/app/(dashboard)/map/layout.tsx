import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Map",
  description: "Interactive map view of all georeferenced wildlife sightings. Cluster view, filter by species and status, export GeoJSON, and pick camera locations.",
};

export default function MapLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
