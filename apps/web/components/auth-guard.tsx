"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import {
  getAuthSnapshot,
  getCachedSession,
  getServerAuthSnapshot,
  subscribeAuth,
} from "@/lib/supabase-client";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { initialized, session } = useSyncExternalStore(
    subscribeAuth,
    getAuthSnapshot,
    getServerAuthSnapshot
  );
  const authorized = initialized && Boolean(session);

  useEffect(() => {
    let active = true;

    getCachedSession().then((resolved) => {
      if (active && !resolved) {
        router.push("/login");
      }
    });

    return () => {
      active = false;
    };
  }, [router]);

  useEffect(() => {
    if (initialized && !session) {
      router.push("/login");
    }
  }, [initialized, session, router]);

  if (!authorized) {
    // Keep private routes strictly locked behind verified session while rendering a clean app-frame skeleton
    return (
      <div className="h-screen w-screen flex bg-base overflow-hidden">
        <div className="hidden md:flex w-64 bg-canopy-deep shrink-0 flex-col p-4 gap-4 border-r border-border/10">
          <div className="flex items-center gap-3 h-10">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">W</div>
            <div className="h-4 w-24 bg-white/10 rounded animate-pulse" />
          </div>
          <div className="h-10 w-full bg-white/5 rounded-md animate-pulse" />
          <div className="space-y-2 mt-2">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-9 w-full bg-white/5 rounded-lg animate-pulse" />
            ))}
          </div>
        </div>
        <div className="flex-1 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="animate-pulse h-9 w-9 bg-accent-forest rounded-lg flex items-center justify-center text-white font-heading font-bold text-sm">W</div>
            <span className="text-xs text-muted-foreground">Loading workspace...</span>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
