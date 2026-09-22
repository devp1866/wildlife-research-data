import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Project overview: sighting counts, review queue, and key metrics for your camera trap data.",
};

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
