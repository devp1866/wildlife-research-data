"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { 
  FolderOpen, Tag, Settings, CheckCircle2, LayoutDashboard, 
  FileText, Menu, Map, Camera, Bell
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ProjectSwitcher from "@/components/project-switcher";
import { LogoutButton } from "@/components/logout-button";
import { useState } from "react";
import { PresenceIndicator } from "@/components/presence-indicator";
import { useProject } from "@/contexts/ProjectContext";

const navItems = [
  { name: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { name: "Explorer", href: "/explorer", icon: FolderOpen },
  { name: "Documents", href: "/documents", icon: FileText },
  { name: "Map", href: "/map", icon: Map },
  { name: "Cameras", href: "/cameras", icon: Camera },
  { name: "Needs Review", href: "/review", icon: CheckCircle2 },
  { name: "Tags", href: "/tags", icon: Tag },
];

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const { pendingInvites, processingCount } = useProject();

  const hasPendingInvites = pendingInvites.length > 0;

  return (
    <div 
      className={`bg-canopy-deep flex flex-col transition-all duration-300 ease-in-out shrink-0 z-10 border-r border-border/10
      ${collapsed ? "w-16 items-center" : "w-64"}
      `}
    >
      <div className={`flex items-center h-16 shrink-0 ${collapsed ? "justify-center" : "px-4 justify-between"}`}>
        {!collapsed && (
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold shadow-sm">
              W
            </div>
            <span className="font-heading font-semibold text-white tracking-wide truncate">Wildlife</span>
          </div>
        )}
        <Button 
          variant="ghost" 
          size="icon" 
          onClick={() => setCollapsed(!collapsed)} 
          className={`text-white/70 hover:text-white hover:bg-white/10 hidden md:flex ${collapsed ? "" : ""}`}
        >
          <Menu className="h-5 w-5 shrink-0" />
        </Button>
      </div>

      <div className={`px-2 mb-2 ${collapsed ? "w-full flex justify-center" : "w-full"}`}>
        <ProjectSwitcher collapsed={collapsed} />
      </div>
      
      {!collapsed && (
        <div className="px-4 mb-4 h-6">
          <PresenceIndicator />
        </div>
      )}

      <nav className={`flex-1 flex flex-col gap-1 px-2 ${collapsed ? "items-center" : ""}`}>
        {navItems.map((item) => {
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;
          const showProcessingBadge = item.href === '/explorer' && processingCount > 0;
          return (
            <Link key={item.name} href={item.href} className="w-full">
              <Button 
                variant="ghost" 
                title={collapsed ? `${item.name}${showProcessingBadge ? ` (${processingCount} processing)` : ''}` : undefined}
                className={`justify-start h-10 ${collapsed ? "w-10 px-0 justify-center rounded-md" : "w-full px-3"} ${
                  isActive 
                    ? "bg-white/10 text-white font-medium" 
                    : "text-white/70 hover:text-white hover:bg-white/5"
                }`}
              >
                <div className="relative">
                  <Icon className={`h-5 w-5 ${collapsed ? "" : "mr-3"} ${isActive ? "text-accent-amber" : ""}`} />
                  {/* 2.4 — Processing indicator dot */}
                  {showProcessingBadge && (
                    <span className="absolute -top-1 -right-1 h-2 w-2 bg-accent-amber rounded-full animate-pulse" />
                  )}
                </div>
                {!collapsed && (
                  <span className="flex-1 flex items-center gap-auto">
                    {item.name}
                    {showProcessingBadge && (
                      <span className="ml-auto text-[10px] bg-accent-amber/20 text-accent-amber px-1.5 py-0.5 rounded-full font-mono">
                        {processingCount}
                      </span>
                    )}
                  </span>
                )}
              </Button>
            </Link>
          );
        })}
      </nav>

      <div className={`mt-auto flex flex-col gap-2 p-2 ${collapsed ? "items-center" : ""}`}>
        {/* Pending Invitations Bell */}
        {hasPendingInvites && (
          <Button
            variant="ghost"
            title={collapsed ? `${pendingInvites.length} pending invite${pendingInvites.length > 1 ? 's' : ''}` : undefined}
            onClick={() => router.push(`/invitations/accept?inviteId=${pendingInvites[0].id}`)}
            className={`justify-start h-10 ${collapsed ? "w-10 px-0 justify-center rounded-md" : "w-full px-3"} text-accent-amber hover:text-accent-amber hover:bg-accent-amber/10 relative`}
          >
            <div className="relative">
              <Bell className={`h-5 w-5 ${collapsed ? "" : "mr-3"}`} />
              <span className="absolute -top-1 -right-1 h-4 w-4 bg-accent-amber text-white text-[9px] font-bold rounded-full flex items-center justify-center">
                {pendingInvites.length}
              </span>
            </div>
            {!collapsed && (
              <span className="font-medium">
                {pendingInvites.length} Invitation{pendingInvites.length > 1 ? 's' : ''}
              </span>
            )}
          </Button>
        )}

        <Link href="/settings" className="w-full">
          <Button 
            variant="ghost" 
            title={collapsed ? "Settings" : undefined}
            className={`justify-start h-10 ${collapsed ? "w-10 px-0 justify-center rounded-md" : "w-full px-3"} text-white/70 hover:text-white hover:bg-white/5`}
          >
            <Settings className={`h-5 w-5 ${collapsed ? "" : "mr-3"}`} />
            {!collapsed && <span>Settings</span>}
          </Button>
        </Link>
        <div className="w-full">
          <LogoutButton collapsed={collapsed} />
        </div>
      </div>
    </div>
  );
}
