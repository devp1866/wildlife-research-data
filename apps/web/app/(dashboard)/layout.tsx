import { FC } from "react";
import { FolderOpen, Tag, Settings, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { ProjectProvider } from "@/contexts/ProjectContext";
import ProjectSwitcher from "@/components/project-switcher";

export const DashboardLayout: FC<{ children: React.ReactNode }> = ({ children }) => {
  return (
    <ProjectProvider>
      <div className="flex h-screen overflow-hidden">
        {/* Global Sidebar Navigation */}
        <div className="w-16 bg-surface border-r border-border-subtle flex flex-col items-center py-4 shrink-0 z-10">
          <div className="h-10 w-10 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold mb-4">
            W
          </div>
          
          <div className="w-full px-2 mb-6">
            <ProjectSwitcher />
          </div>
        
        <nav className="flex-1 flex flex-col gap-4 w-full px-2">
          <Link href="/explorer" className="w-full">
            <Button variant="ghost" size="icon" title="Explorer" className="w-full h-12 text-muted-foreground hover:text-accent-forest hover:bg-surface-sunken">
              <FolderOpen className="h-5 w-5" />
            </Button>
          </Link>
          <Link href="/tags" className="w-full">
            <Button variant="ghost" size="icon" title="Tags" className="w-full h-12 text-muted-foreground hover:text-accent-forest hover:bg-surface-sunken">
              <Tag className="h-5 w-5" />
            </Button>
          </Link>
          <Link href="/review" className="w-full">
            <Button variant="ghost" size="icon" title="Needs Review" className="w-full h-12 text-muted-foreground hover:text-accent-forest hover:bg-surface-sunken">
              <CheckCircle2 className="h-5 w-5" />
            </Button>
          </Link>
        </nav>

        <div className="mt-auto flex flex-col gap-4 w-full px-2">
          <Link href="/settings" className="w-full">
            <Button variant="ghost" size="icon" className="w-full h-12 text-muted-foreground hover:text-foreground">
              <Settings className="h-5 w-5" />
            </Button>
          </Link>
          <div className="h-10 w-10 bg-surface-sunken rounded-full border border-border-subtle overflow-hidden mx-auto">
            {/* User Avatar Placeholder */}
          </div>
        </div>
      </div>

      {/* Main Content (Changes per route) */}
      <div className="flex-1 min-w-0 overflow-y-auto">
        {children}
        </div>
      </div>
    </ProjectProvider>
  );
}

export default DashboardLayout;
