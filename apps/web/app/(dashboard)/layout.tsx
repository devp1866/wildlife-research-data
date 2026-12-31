'use client';

import { FC, useEffect } from "react";
import { usePathname } from "next/navigation";
import { ProjectProvider } from "@/contexts/ProjectContext";
import { SightingSelectionProvider } from "@/contexts/SightingSelectionContext";
import { AuthGuard } from "@/components/auth-guard";
import { ErrorBoundary } from "@/components/error-boundary";
import { Sidebar } from "@/components/sidebar";

function formatRouteTitle(pathname: string): string {
  const segments = pathname.split('/').filter(Boolean);
  if (segments.length === 0) return 'Dashboard';
  const last = segments[segments.length - 1];
  if (last === 'accept' && segments[0] === 'invitations') return 'Accept Invitation';
  return last
    .split('-')
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export const DashboardLayout: FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();

  useEffect(() => {
    if (!pathname) return;
    document.title = `${formatRouteTitle(pathname)} | WildlifeData`;
  }, [pathname]);

  return (
    <AuthGuard>
      <ProjectProvider>
        <SightingSelectionProvider>
          <div className="flex flex-col md:flex-row h-dvh overflow-hidden print:h-auto print:overflow-visible print:block bg-base">
            <a
              href="#main-content"
              className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[100] focus:px-4 focus:py-2 focus:bg-accent-forest focus:text-white focus:rounded-md focus:shadow-lg focus:text-sm focus:font-medium print:hidden"
            >
              Skip to main content
            </a>

            <div className="print:hidden shrink-0 md:h-full bg-canopy-deep flex flex-col">
              <ErrorBoundary>
                <Sidebar />
              </ErrorBoundary>
            </div>

            <main
              id="main-content"
              tabIndex={-1}
              className="flex-1 min-w-0 overflow-y-auto focus:outline-none print:overflow-visible print:h-auto print:block"
            >
              <ErrorBoundary>
                {children}
              </ErrorBoundary>
            </main>
          </div>
        </SightingSelectionProvider>
      </ProjectProvider>
    </AuthGuard>
  );
};

export default DashboardLayout;
