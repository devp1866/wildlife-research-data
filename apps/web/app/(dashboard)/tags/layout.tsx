import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Tags",
  description: "Create and manage classification tags for wildlife species and habitat types. Tag sightings for easy filtering in the Explorer.",
};

export default function TagsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
