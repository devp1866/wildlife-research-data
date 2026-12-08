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
    return <div className="flex items-center gap-3 w-44 h-9" />;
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
          <Button className="bg-accent-forest text-white hover:bg-accent-forest/90 h-9 px-4 text-sm gap-2 shadow-sm">
            <LayoutDashboard className="h-4 w-4" />
            <span>Open Workspace</span>
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      <Link href="/login">
        <Button
          variant="ghost"
          className={
            isDark
              ? "text-white/80 hover:text-white hover:bg-white/10"
              : "text-muted-foreground hover:text-foreground"
          }
        >
          Log in
        </Button>
      </Link>
      <Link href="/register">
        <Button className="bg-accent-forest text-white hover:bg-accent-forest/90">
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
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <Link href="/dashboard">
            <Button size="lg" className="h-14 px-10 bg-white text-accent-forest hover:bg-white/90 rounded-full shadow-lg hover:shadow-xl transition-all font-semibold text-[16px]">
              Open Workspace
              <ArrowRight className="ml-2 h-5 w-5" />
            </Button>
          </Link>
          <Link href="/explorer">
            <Button size="lg" variant="outline" className="h-14 px-8 rounded-full border-white/40 text-white hover:bg-white/10 hover:text-white bg-transparent">
              Browse Explorer
            </Button>
          </Link>
        </div>
      );
    }

    return (
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        <Link href="/dashboard">
          <Button size="lg" className="h-14 px-8 bg-accent-amber hover:bg-accent-amber/90 text-white rounded-full font-medium text-lg border-0 shadow-lg transition-transform hover:scale-105">
            Open Workspace
            <ArrowRight className="ml-2 h-5 w-5" />
          </Button>
        </Link>
        <Link href="/explorer">
          <Button size="lg" variant="outline" className="h-14 px-8 rounded-full border-white/30 text-white hover:bg-white/10 hover:text-white transition-colors bg-transparent">
            Browse Explorer
          </Button>
        </Link>
      </div>
    );
  }

  if (location === "cta") {
    return (
      <Link href="/register">
        <Button size="lg" className="h-14 px-10 bg-white text-accent-forest hover:bg-white/90 rounded-full shadow-lg hover:shadow-xl transition-all font-semibold text-[16px]">
          Create Free Account
        </Button>
      </Link>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
      <Link href="/register">
        <Button size="lg" className="h-14 px-8 bg-accent-amber hover:bg-accent-amber/90 text-white rounded-full font-medium text-lg border-0 shadow-lg transition-transform hover:scale-105">
          Start Free Project
          <ArrowRight className="ml-2 h-5 w-5" />
        </Button>
      </Link>
      <Link href="/login">
        <Button size="lg" variant="outline" className="h-14 px-8 rounded-full border-white/30 text-white hover:bg-white/10 hover:text-white transition-colors bg-transparent">
          Log In
        </Button>
      </Link>
    </div>
  );
}
