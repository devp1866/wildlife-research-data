"use client";

import Link from "next/link";
import { ArrowLeft, FolderOpen, BarChart3, CheckCircle2, Settings, LayoutDashboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthNavigation, useAuthStatus } from "@/components/auth-navigation";

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const isAuth = useAuthStatus();
  if (isAuth) return null;
  return <>{children}</>;
}

/**
 * Unified top shell for shared info pages (/about-us, /contact, /support, /privacy, /terms).
 * Seamlessly adapts between signed-in workspace navigation (without unmounting/re-creating
 * redundant providers) and clean public navigation for visitors.
 */
export function ConditionalDashboardWrapper({
  children,
  publicHeader,
}: {
  children: React.ReactNode;
  publicHeader?: React.ReactNode;
}) {
  const isAuth = useAuthStatus();

  const workspaceHeader = (
    <header className="sticky top-0 w-full z-40 bg-canopy-deep text-white border-b border-white/10">
      <div className="container mx-auto px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-6">
          <Link href="/dashboard" className="flex items-center gap-2.5 shrink-0">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm shadow-sm">
              W
            </div>
            <span className="font-heading font-semibold text-base tracking-wide text-white">WildlifeData</span>
          </Link>

          <nav className="hidden md:flex items-center gap-1 text-sm text-white/75">
            <Link href="/dashboard" className="px-3 py-1.5 rounded-md hover:text-white hover:bg-white/10 transition-colors inline-flex items-center gap-1.5">
              <LayoutDashboard className="h-3.5 w-3.5" /> Dashboard
            </Link>
            <Link href="/explorer" className="px-3 py-1.5 rounded-md hover:text-white hover:bg-white/10 transition-colors inline-flex items-center gap-1.5">
              <FolderOpen className="h-3.5 w-3.5" /> Explorer
            </Link>
            <Link href="/review" className="px-3 py-1.5 rounded-md hover:text-white hover:bg-white/10 transition-colors inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5" /> Needs Review
            </Link>
            <Link href="/analytics" className="px-3 py-1.5 rounded-md hover:text-white hover:bg-white/10 transition-colors inline-flex items-center gap-1.5">
              <BarChart3 className="h-3.5 w-3.5" /> Analytics
            </Link>
            <Link href="/settings/profile" className="px-3 py-1.5 rounded-md hover:text-white hover:bg-white/10 transition-colors inline-flex items-center gap-1.5">
              <Settings className="h-3.5 w-3.5" /> Settings
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link href="/" className="hidden sm:inline-flex text-xs text-white/70 hover:text-white px-2.5 py-1.5 rounded-md hover:bg-white/10 transition-colors">
            Home
          </Link>
          <Link href="/dashboard">
            <Button size="sm" className="bg-accent-forest hover:bg-accent-forest/90 text-white h-9 gap-1.5">
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Workspace
            </Button>
          </Link>
        </div>
      </div>
    </header>
  );

  const defaultPublicHeader = (
    <header className="sticky top-0 w-full z-40 bg-surface/95 backdrop-blur-md border-b border-border-subtle">
      <div className="container mx-auto px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2 shrink-0">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">
              W
            </div>
            <span className="font-heading font-semibold text-lg tracking-tight text-foreground">WildlifeData</span>
          </Link>
          <nav className="hidden md:flex items-center gap-5 text-sm text-muted-foreground">
            <Link href="/#features" className="hover:text-foreground transition-colors">Features</Link>
            <Link href="/about-us" className="hover:text-foreground transition-colors">About</Link>
            <Link href="/support" className="hover:text-foreground transition-colors">Support</Link>
            <Link href="/contact" className="hover:text-foreground transition-colors">Contact</Link>
          </nav>
        </div>
        <AuthNavigation variant="light" />
      </div>
    </header>
  );

  return (
    <div className="min-h-screen bg-base text-foreground flex flex-col">
      {isAuth === true ? workspaceHeader : (publicHeader || defaultPublicHeader)}
      <div className="flex-1">{children}</div>
    </div>
  );
}
