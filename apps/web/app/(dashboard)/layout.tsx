'use client';

import { FC } from "react";
import { ProjectProvider } from "@/contexts/ProjectContext";
import { SightingSelectionProvider } from "@/contexts/SightingSelectionContext";
import { AuthGuard } from "@/components/auth-guard";
import { ErrorBoundary } from "@/components/error-boundary";

import { Sidebar } from "@/components/sidebar";

export const DashboardLayout: FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <AuthGuard>
      <ProjectProvider>
        <SightingSelectionProvider>
          <div className="flex h-screen overflow-hidden print:h-auto print:overflow-visible print:block">
            <div className="print:hidden shrink-0 h-full bg-canopy-deep flex flex-col">
              <ErrorBoundary>
                <Sidebar />
              </ErrorBoundary>
            </div>

            {/* Main Content (Changes per route) */}
            <div className="flex-1 min-w-0 overflow-y-auto scroll-smooth no-scrollbar print:overflow-visible print:h-auto print:block">
              <ErrorBoundary>
                {children}
              </ErrorBoundary>
            </div>
          </div>
        </SightingSelectionProvider>
      </ProjectProvider>
    </AuthGuard>
  );
}

export default DashboardLayout;
