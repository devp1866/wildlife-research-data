"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft, FolderOpen, BarChart3, CheckCircle2, Settings, LayoutDashboard, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AuthNavigation, useAuthStatus } from "@/components/auth-navigation";

export function GuestOnly({ children }: { children: React.ReactNode }) {
  const isAuth = useAuthStatus();
  if (isAuth) return null;
  return <>{children}</>;
}

const publicLinks = [
  { href: "/#features", label: "Features" },
  { href: "/about-us", label: "About" },
  { href: "/support", label: "Support" },
  { href: "/contact", label: "Contact" },
];

const workspaceLinks = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/explorer", label: "Explorer", icon: FolderOpen },
  { href: "/review", label: "Needs Review", icon: CheckCircle2 },
  { href: "/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/settings/profile", label: "Settings", icon: Settings },
];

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
  const pathname = usePathname();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const workspaceHeader = (
    <header className="sticky top-0 w-full z-40 bg-canopy-deep text-white border-b border-white/10">
      <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-6 min-w-0">
          <Link href="/dashboard" className="flex items-center gap-2.5 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm shadow-xs">
              W
            </div>
            <span className="font-heading font-semibold text-base tracking-wide text-white">WildlifeData</span>
          </Link>

          <nav aria-label="Workspace navigation" className="hidden md:flex items-center gap-1 text-sm">
            {workspaceLinks.map((item) => {
              const Icon = item.icon;
              const isActive = pathname?.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`px-3 py-1.5 rounded-md transition-colors inline-flex items-center gap-1.5 ${
                    isActive
                      ? "bg-white/15 text-white font-medium"
                      : "text-white/75 hover:text-white hover:bg-white/10"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" /> {item.label}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link href="/" className="hidden sm:inline-flex text-xs text-white/75 hover:text-white px-2.5 py-1.5 rounded-md hover:bg-white/10 transition-colors">
            Home
          </Link>
          <Link href="/dashboard">
            <Button size="sm" className="bg-accent-forest hover:bg-canopy-mid text-white h-9 gap-1.5 px-3">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Back to Workspace</span>
              <span className="sm:hidden">Workspace</span>
            </Button>
          </Link>
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            className="md:hidden h-9 w-9 inline-flex items-center justify-center rounded-md text-white/85 hover:bg-white/10"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav aria-label="Mobile workspace navigation" className="md:hidden border-t border-white/10 bg-canopy-deep px-4 py-3 flex flex-col gap-1">
          {workspaceLinks.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-white/85 hover:bg-white/10"
              >
                <Icon className="h-4 w-4" /> {item.label}
              </Link>
            );
          })}
          <Link
            href="/"
            onClick={() => setMobileMenuOpen(false)}
            className="flex items-center gap-2.5 px-3 py-2 rounded-md text-sm text-white/75 hover:bg-white/10 border-t border-white/10 mt-1 pt-2.5"
          >
            Home Overview
          </Link>
        </nav>
      )}
    </header>
  );

  const defaultPublicHeader = (
    <header className="sticky top-0 w-full z-40 bg-surface/95 backdrop-blur-md border-b border-border-subtle">
      <div className="container mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-6 min-w-0">
          <Link href="/" className="flex items-center gap-2 shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-forest">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">
              W
            </div>
            <span className="font-heading font-semibold text-base sm:text-lg tracking-tight text-foreground">WildlifeData</span>
          </Link>
          <nav aria-label="Main navigation" className="hidden md:flex items-center gap-5 text-sm">
            {publicLinks.map((item) => {
              const isActive = item.href !== "/#features" && pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  className={`transition-colors ${
                    isActive
                      ? "text-accent-forest font-medium"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <AuthNavigation variant="light" />
          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileMenuOpen}
            className="md:hidden h-9 w-9 inline-flex items-center justify-center rounded-md text-foreground hover:bg-surface-sunken"
          >
            {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <nav aria-label="Mobile navigation" className="md:hidden border-t border-border-subtle bg-surface px-4 py-3 flex flex-col gap-1">
          {publicLinks.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setMobileMenuOpen(false)}
              className="px-3 py-2 rounded-md text-sm text-foreground hover:bg-surface-sunken"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );

  return (
    <div className="min-h-screen bg-base text-foreground flex flex-col">
      {isAuth === true ? workspaceHeader : (publicHeader || defaultPublicHeader)}
      <div className="flex-1">{children}</div>
    </div>
  );
}
