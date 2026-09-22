import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Explorer",
  description: "Browse, filter and manage all camera trap sightings. Sort by species, status, camera, and date. Drag images to folders and batch-process results.",
};

export default function ExplorerLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
