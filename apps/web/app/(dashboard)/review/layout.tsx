import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Needs Review",
  description: "Review AI classifications that need human verification. Confirm species identifications or correct them. Keyboard shortcuts available for fast review.",
};

export default function ReviewLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
