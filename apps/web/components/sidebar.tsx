"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FolderOpen, Tag, Settings, CheckCircle2, LayoutDashboard,
  FileText, Menu, Map, Camera, Bell, BarChart3, ScrollText,
  Home, LifeBuoy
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
  { name: "Analytics", href: "/analytics", icon: BarChart3 },
  { name: "Reports", href: "/reports", icon: ScrollText },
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
    <aside
      className={`bg-canopy-deep flex flex-col h-full min-h-screen transition-[width] duration-200 ease-out shrink-0 z-10 border-r border-border/10 select-none overflow-hidden
      ${collapsed ? "w-16" : "w-64"}
      `}
    >
      <div className={`flex items-center h-16 shrink-0 px-3 ${collapsed ? "justify-center" : "justify-between"}`}>
        <Link href="/dashboard" className="flex items-center gap-3 overflow-hidden group" title="WildlifeData Command Center">
          <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold shadow-sm shrink-0 group-hover:bg-accent-forest/90 transition-colors">
            W
          </div>
          <span className={`font-heading font-semibold text-white tracking-wide truncate whitespace-nowrap transition-all duration-150 ${collapsed ? "w-0 opacity-0" : "w-auto opacity-100"}`}>
            WildlifeData
          </span>
        </Link>
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setCollapsed(!collapsed)}
          className="text-white/70 hover:text-white hover:bg-white/10 hidden md:flex shrink-0 h-8 w-8"
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        >
          <Menu className="h-4 w-4 shrink-0" />
        </Button>
      </div>

      <div className="px-2 mb-2 w-full">
        <ProjectSwitcher collapsed={collapsed} />
      </div>

      <div className={`transition-all duration-150 overflow-hidden ${collapsed ? "h-0 opacity-0 mb-0" : "h-6 opacity-100 mb-4 px-4"}`}>
        <PresenceIndicator />
      </div>

      <nav className="flex-1 flex flex-col gap-1 px-2 overflow-y-auto overflow-x-hidden no-scrollbar">
        {navItems.map((item) => {
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;
          const showProcessingBadge = item.href === '/explorer' && processingCount > 0;
          return (
            <Link key={item.name} href={item.href} className="w-full">
              <Button
                variant="ghost"
                title={collapsed ? `${item.name}${showProcessingBadge ? ` (${processingCount} processing)` : ''}` : undefined}
                className={`justify-start h-10 w-full px-2.5 rounded-lg transition-colors overflow-hidden ${
                  isActive
                    ? "bg-white/10 text-white font-medium"
                    : "text-white/70 hover:text-white hover:bg-white/5"
                }`}
              >
                <div className="relative shrink-0 flex items-center justify-center">
                  <Icon className={`h-5 w-5 shrink-0 ${isActive ? "text-accent-amber" : ""}`} />
                  {showProcessingBadge && (
                    <span className="absolute -top-1 -right-1 h-2 w-2 bg-accent-amber rounded-full animate-pulse" />
                  )}
                </div>
                <span className={`ml-3 whitespace-nowrap overflow-hidden transition-all duration-150 flex-1 flex items-center justify-between ${
                  collapsed ? "w-0 opacity-0 pointer-events-none" : "w-auto opacity-100"
                }`}>
                  <span className="truncate">{item.name}</span>
                  {showProcessingBadge && (
                    <span className="ml-2 text-[10px] bg-accent-amber/20 text-accent-amber px-1.5 py-0.5 rounded-full font-mono shrink-0">
                      {processingCount}
                    </span>
                  )}
                </span>
              </Button>
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-1 p-2 pt-3 border-t border-white/10 overflow-x-hidden shrink-0">
        {/* Pending Invitations Bell */}
        {hasPendingInvites && (
          <Button
            variant="ghost"
            title={collapsed ? `${pendingInvites.length} pending invite${pendingInvites.length > 1 ? 's' : ''}` : undefined}
            onClick={() => router.push(`/invitations/accept?inviteId=${pendingInvites[0].id}`)}
            className="justify-start h-10 w-full px-2.5 rounded-lg text-accent-amber hover:text-accent-amber hover:bg-accent-amber/10 relative overflow-hidden"
          >
            <div className="relative shrink-0 flex items-center justify-center">
              <Bell className="h-5 w-5 shrink-0" />
              <span className="absolute -top-1 -right-1 h-4 w-4 bg-accent-amber text-white text-[9px] font-bold rounded-full flex items-center justify-center">
                {pendingInvites.length}
              </span>
            </div>
            <span className={`ml-3 whitespace-nowrap overflow-hidden transition-all duration-150 font-medium ${
              collapsed ? "w-0 opacity-0 pointer-events-none" : "w-auto opacity-100"
            }`}>
              {pendingInvites.length} Invitation{pendingInvites.length > 1 ? 's' : ''}
            </span>
          </Button>
        )}

        <Link href="/support" className="w-full">
          <Button
            variant="ghost"
            title={collapsed ? "Support & FAQ" : undefined}
            className={`justify-start h-9 w-full px-2.5 rounded-lg overflow-hidden ${
              pathname.startsWith('/support')
                ? "bg-white/10 text-white font-medium"
                : "text-white/65 hover:text-white hover:bg-white/5"
            }`}
          >
            <div className="shrink-0 flex items-center justify-center">
              <LifeBuoy className="h-4 w-4 shrink-0" />
            </div>
            <span className={`ml-3 text-sm whitespace-nowrap overflow-hidden transition-all duration-150 ${
              collapsed ? "w-0 opacity-0 pointer-events-none" : "w-auto opacity-100"
            }`}>
              Support &amp; Docs
            </span>
          </Button>
        </Link>

        <Link href="/" className="w-full">
          <Button
            variant="ghost"
            title={collapsed ? "Platform Home" : undefined}
            className="justify-start h-9 w-full px-2.5 rounded-lg text-white/65 hover:text-white hover:bg-white/5 overflow-hidden"
          >
            <div className="shrink-0 flex items-center justify-center">
              <Home className="h-4 w-4 shrink-0" />
            </div>
            <span className={`ml-3 text-sm whitespace-nowrap overflow-hidden transition-all duration-150 ${
              collapsed ? "w-0 opacity-0 pointer-events-none" : "w-auto opacity-100"
            }`}>
              Home Overview
            </span>
          </Button>
        </Link>

        <Link href="/settings" className="w-full">
          <Button
            variant="ghost"
            title={collapsed ? "Settings" : undefined}
            className={`justify-start h-10 w-full px-2.5 rounded-lg overflow-hidden ${
              pathname.startsWith('/settings')
                ? "bg-white/10 text-white font-medium"
                : "text-white/70 hover:text-white hover:bg-white/5"
            }`}
          >
            <div className="shrink-0 flex items-center justify-center">
              <Settings className="h-5 w-5 shrink-0" />
            </div>
            <span className={`ml-3 whitespace-nowrap overflow-hidden transition-all duration-150 ${
              collapsed ? "w-0 opacity-0 pointer-events-none" : "w-auto opacity-100"
            }`}>
              Settings
            </span>
          </Button>
        </Link>

        <div className="w-full">
          <LogoutButton collapsed={collapsed} />
        </div>
      </div>
    </aside>
  );
}
