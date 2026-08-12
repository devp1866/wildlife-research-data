"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { 
  FolderOpen, Tag, Settings, CheckCircle2, LayoutDashboard, 
  FileText, Menu, Map, Camera
} from "lucide-react";
import { Button } from "@/components/ui/button";
import ProjectSwitcher from "@/components/project-switcher";
import { LogoutButton } from "@/components/logout-button";
import { useState } from "react";
import { PresenceIndicator } from "@/components/presence-indicator";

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
  const [collapsed, setCollapsed] = useState(false);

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
          return (
            <Link key={item.name} href={item.href} className="w-full">
              <Button 
                variant="ghost" 
                title={collapsed ? item.name : undefined}
                className={`justify-start h-10 ${collapsed ? "w-10 px-0 justify-center rounded-md" : "w-full px-3"} ${
                  isActive 
                    ? "bg-white/10 text-white font-medium" 
                    : "text-white/70 hover:text-white hover:bg-white/5"
                }`}
              >
                <Icon className={`h-5 w-5 ${collapsed ? "" : "mr-3"} ${isActive ? "text-accent-amber" : ""}`} />
                {!collapsed && <span>{item.name}</span>}
              </Button>
            </Link>
          );
        })}
      </nav>

      <div className={`mt-auto flex flex-col gap-2 p-2 ${collapsed ? "items-center" : ""}`}>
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
