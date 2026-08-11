import { FC } from "react";
import { FolderOpen, Tag, Settings, CheckCircle2, LayoutDashboard } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ProjectProvider } from "@/contexts/ProjectContext";
import { SightingSelectionProvider } from "@/contexts/SightingSelectionContext";
import ProjectSwitcher from "@/components/project-switcher";
import { AuthGuard } from "@/components/auth-guard";

import { LogoutButton } from "@/components/logout-button";
import { Sidebar } from "@/components/sidebar";

export const DashboardLayout: FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <AuthGuard>
      <ProjectProvider>
        <SightingSelectionProvider>
          <div className="flex h-screen overflow-hidden">
            <Sidebar />

            {/* Main Content (Changes per route) */}
            <div className="flex-1 min-w-0 overflow-y-auto scroll-smooth">
              {children}
            </div>
          </div>
        </SightingSelectionProvider>
      </ProjectProvider>
    </AuthGuard>
  );
}

export default DashboardLayout;
