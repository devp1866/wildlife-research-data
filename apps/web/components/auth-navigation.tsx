"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { ArrowRight, LayoutDashboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getAuthSnapshot, getServerAuthSnapshot, subscribeAuth } from "@/lib/supabase-client";

export function useAuthStatus(): boolean | null {
  const { initialized, session } = useSyncExternalStore(
    subscribeAuth,
    getAuthSnapshot,
    getServerAuthSnapshot
  );
  return initialized ? Boolean(session) : null;
}

export function AuthNavigation({ variant = "light" }: { variant?: "light" | "dark" }) {
  const isLoggedIn = useAuthStatus();
  const isDark = variant === "dark";

  if (isLoggedIn === null) {
    return <div className="flex items-center gap-2 w-28 sm:w-44 h-9" aria-hidden="true" />;
  }

  if (isLoggedIn) {
    return (
      <div className="flex items-center gap-2 sm:gap-3">
        <Link
          href="/explorer"
          className={`hidden sm:inline-flex text-sm font-medium px-3 py-1.5 rounded-md transition-colors ${
            isDark
              ? "text-white/80 hover:text-white hover:bg-white/10"
              : "text-muted-foreground hover:text-foreground hover:bg-surface-sunken"
          }`}
        >
          Explorer
        </Link>
        <Link
          href="/review"
          className={`hidden md:inline-flex text-sm font-medium px-3 py-1.5 rounded-md transition-colors ${
            isDark
              ? "text-white/80 hover:text-white hover:bg-white/10"
              : "text-muted-foreground hover:text-foreground hover:bg-surface-sunken"
          }`}
        >
          Needs Review
        </Link>
        <Link href="/dashboard">
          <Button className="bg-accent-forest text-white hover:bg-canopy-mid h-9 px-3 sm:px-4 text-sm gap-1.5 shadow-xs">
            <LayoutDashboard className="h-4 w-4" />
            <span className="hidden sm:inline">Open Workspace</span>
            <span className="sm:hidden">Workspace</span>
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5 sm:gap-3">
      <Link href="/login">
        <Button
          variant="ghost"
          className={`h-9 px-2.5 sm:px-3 text-sm ${
            isDark
              ? "text-white/85 hover:text-white hover:bg-white/10"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          Log in
        </Button>
      </Link>
      <Link href="/register">
        <Button className="bg-accent-forest text-white hover:bg-canopy-mid h-9 px-3 sm:px-4 text-sm">
          Get Started
        </Button>
      </Link>
    </div>
  );
}

export function HomeHeroActions({ location = "hero" }: { location?: "hero" | "cta" }) {
  const isLoggedIn = useAuthStatus();

  if (isLoggedIn) {
    if (location === "cta") {
      return (
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link href="/dashboard">
            <Button size="lg" className="h-12 px-8 bg-white text-canopy-deep hover:bg-base rounded-md shadow-sm font-semibold text-[15px]">
              Open Workspace
              <ArrowRight className="ml-2 h-4 w-4" />
            </Button>
          </Link>
          <Link href="/explorer">
            <Button size="lg" variant="outline" className="h-12 px-7 rounded-md border-white/40 text-white hover:bg-white/10 hover:text-white bg-transparent text-[15px]">
              Browse Explorer
            </Button>
          </Link>
        </div>
      );
    }

    return (
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        <Link href="/dashboard">
          <Button size="lg" className="h-12 px-8 bg-accent-amber-on-dark hover:bg-accent-amber-on-dark/90 text-canopy-deep rounded-md font-semibold text-[15px] border-0 shadow-md transition-colors">
            Open Workspace
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </Link>
        <Link href="/explorer">
          <Button size="lg" variant="outline" className="h-12 px-7 rounded-md border-white/35 text-white hover:bg-white/10 hover:text-white transition-colors bg-transparent text-[15px]">
            Browse Explorer
          </Button>
        </Link>
      </div>
    );
  }

  if (location === "cta") {
    return (
      <Link href="/register">
        <Button size="lg" className="h-12 px-8 bg-white text-canopy-deep hover:bg-base rounded-md shadow-sm font-semibold text-[15px]">
          Create Free Account
          <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </Link>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
      <Link href="/register">
        <Button size="lg" className="h-12 px-8 bg-accent-amber-on-dark hover:bg-accent-amber-on-dark/90 text-canopy-deep rounded-md font-semibold text-[15px] border-0 shadow-md transition-colors">
          Start Free Project
          <ArrowRight className="ml-2 h-4 w-4" />
        </Button>
      </Link>
      <Link href="/login">
        <Button size="lg" variant="outline" className="h-12 px-7 rounded-md border-white/35 text-white hover:bg-white/10 hover:text-white transition-colors bg-transparent text-[15px]">
          Log In
        </Button>
      </Link>
    </div>
  );
}
