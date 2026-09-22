import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Cameras",
  description: "Register and manage camera traps for your project. Associate GPS coordinates so uploaded images inherit location data automatically.",
};

export default function CamerasLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
