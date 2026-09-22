import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Analytics",
  description: "Visualize species distribution, detection trends over time, and confidence score histograms. Export charts for reports.",
};

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
