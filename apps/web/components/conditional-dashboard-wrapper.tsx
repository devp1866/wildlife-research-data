"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase-client";
import { Sidebar } from "@/components/sidebar";
import { ProjectProvider } from "@/contexts/ProjectContext";

export function ConditionalDashboardWrapper({ children, publicHeader }: { children: React.ReactNode, publicHeader: React.ReactNode }) {
  const [isAuth, setIsAuth] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsAuth(!!session);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setIsAuth(!!session);
    });
    return () => subscription.unsubscribe();
  }, []);

  if (isAuth === null) {
    return <div className="min-h-screen bg-base" />;
  }

  if (isAuth) {
    return (
      <ProjectProvider>
        <div className="flex h-screen overflow-hidden bg-base text-foreground">
          <div className="h-full bg-canopy-deep shrink-0 flex flex-col">
            <Sidebar />
          </div>
          <div className="flex-1 min-w-0 overflow-y-auto scroll-smooth">
            {children}
          </div>
        </div>
      </ProjectProvider>
    );
  }

  return (
    <div className="min-h-screen bg-base text-foreground">
      {publicHeader}
      {children}
    </div>
  );
}
