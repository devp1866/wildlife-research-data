"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  FolderOpen, Tag, Settings, CheckCircle2, LayoutDashboard,
  FileText, Menu, Map, Camera, Bell, BarChart3, ScrollText,
  Home, LifeBuoy, X, PanelLeftClose, PanelLeftOpen
} from "lucide-react";
import { useState, useEffect, useCallback, useRef, useSyncExternalStore } from "react";
import ProjectSwitcher from "@/components/project-switcher";
import { LogoutButton } from "@/components/logout-button";
import { PresenceIndicator } from "@/components/presence-indicator";
import { useProject } from "@/contexts/ProjectContext";

const SIDEBAR_STORAGE_KEY = "wildlife_sidebar_collapsed";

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

const sidebarListeners = new Set<() => void>();

function subscribeSidebarCollapsed(listener: () => void) {
  sidebarListeners.add(listener);
  const onStorage = (e: StorageEvent) => {
    if (e.key === SIDEBAR_STORAGE_KEY) listener();
  };
  if (typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    sidebarListeners.delete(listener);
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

function getSidebarCollapsedSnapshot(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function getServerSidebarCollapsedSnapshot(): boolean {
  return false;
}

function setPersistedSidebarCollapsed(next: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Non-fatal in private browsing / restricted storage
  }
  sidebarListeners.forEach((fn) => fn());
}

function SidebarContent({
  collapsed,
  onToggleCollapse,
  onNavigate,
  isMobile = false,
}: {
  collapsed: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
  isMobile?: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { pendingInvites, processingCount } = useProject();
  const hasPendingInvites = pendingInvites.length > 0;
  const isCompact = !isMobile && collapsed;

  const navLinkClass = (isActive: boolean) =>
    `relative group flex items-center h-9 w-full px-2.5 rounded-md text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark ${
      isActive
        ? "bg-white/12 text-white font-medium"
        : "text-white/75 hover:text-white hover:bg-white/8"
    }`;

  const utilityLinkClass = (isActive: boolean) =>
    `relative group flex items-center h-9 w-full px-2.5 rounded-md text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark ${
      isActive
        ? "bg-white/12 text-white font-medium"
        : "text-white/70 hover:text-white hover:bg-white/8"
    }`;

  return (
    <div className="flex flex-col h-full bg-canopy-deep text-white select-none">
      {/* Brand header */}
      <div className={`flex items-center h-14 md:h-16 shrink-0 px-3 ${isCompact ? "justify-center" : "justify-between"}`}>
        <Link
          href="/dashboard"
          onClick={onNavigate}
          className="flex items-center gap-2.5 overflow-hidden rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark group"
          title="WildlifeData Command Center"
        >
          <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold shadow-xs shrink-0 group-hover:bg-canopy-mid transition-colors">
            W
          </div>
          {!isCompact && (
            <span className="font-heading font-semibold text-white tracking-wide truncate whitespace-nowrap">
              WildlifeData
            </span>
          )}
        </Link>

        {isMobile ? (
          <button
            type="button"
            onClick={onNavigate}
            aria-label="Close navigation menu"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-white/75 hover:text-white hover:bg-white/10 outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          onToggleCollapse && !isCompact && (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="h-8 w-8 inline-flex items-center justify-center rounded-md text-white/70 hover:text-white hover:bg-white/10 outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark shrink-0 transition-colors"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )
        )}
      </div>

      {/* Expand button when collapsed on desktop */}
      {isCompact && onToggleCollapse && (
        <div className="px-2 pb-2 flex justify-center">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Expand sidebar"
            title="Expand sidebar"
            className="h-8 w-8 inline-flex items-center justify-center rounded-md text-white/70 hover:text-white hover:bg-white/10 outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark transition-colors"
          >
            <PanelLeftOpen className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Project switcher */}
      <div className="px-2 mb-2 w-full">
        <ProjectSwitcher collapsed={isCompact} isMobile={isMobile} />
      </div>

      {/* Active collaborators (only takes space when collaborators are present) */}
      {!isCompact && (
        <div className="empty:hidden px-2 mb-2">
          <PresenceIndicator />
        </div>
      )}

      {/* Primary Workspace Navigation */}
      <nav aria-label="Workspace navigation" className="flex-1 flex flex-col gap-0.5 px-2 pt-1 overflow-y-auto overflow-x-hidden no-scrollbar">
        {!isCompact && (
          <div className="px-2.5 pt-2 pb-1.5 text-[10px] font-medium uppercase tracking-wider text-white/50">
            Workspace
          </div>
        )}
        {navItems.map((item) => {
          const isActive = pathname.startsWith(item.href);
          const Icon = item.icon;
          const showProcessingBadge = item.href === "/explorer" && processingCount > 0;
          return (
            <Link
              key={item.name}
              href={item.href}
              onClick={onNavigate}
              aria-current={isActive ? "page" : undefined}
              title={isCompact ? `${item.name}${showProcessingBadge ? ` (${processingCount} processing)` : ""}` : undefined}
              className={`${navLinkClass(isActive)} ${isCompact ? "justify-center px-0" : ""}`}
            >
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-accent-amber-on-dark"
                />
              )}
              <div className="relative shrink-0 flex items-center justify-center">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-accent-amber-on-dark" : "text-white/75 group-hover:text-white"}`} />
                {showProcessingBadge && isCompact && (
                  <span className="absolute -top-1 -right-1 h-2 w-2 bg-accent-amber-on-dark rounded-full" />
                )}
              </div>
              {!isCompact && (
                <span className="ml-3 whitespace-nowrap overflow-hidden flex-1 flex items-center justify-between">
                  <span className="truncate">{item.name}</span>
                  {showProcessingBadge && (
                    <span className="ml-2 text-[10px] font-semibold bg-accent-amber-on-dark text-canopy-deep px-1.5 py-0.5 rounded-sm font-mono shrink-0 leading-none">
                      {processingCount}
                    </span>
                  )}
                </span>
              )}
            </Link>
          );
        })}
      </nav>

      {/* Utilities / Bottom-anchored section */}
      <div className="mt-auto flex flex-col gap-0.5 p-2 pt-2.5 border-t border-white/10 overflow-x-hidden shrink-0">
        {hasPendingInvites && (
          <button
            type="button"
            title={isCompact ? `${pendingInvites.length} pending invite${pendingInvites.length > 1 ? "s" : ""}` : undefined}
            onClick={() => {
              onNavigate?.();
              router.push(`/invitations/accept?inviteId=${pendingInvites[0].id}`);
            }}
            className={`relative flex items-center h-9 w-full px-2.5 rounded-md text-sm text-accent-amber-on-dark hover:bg-white/10 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark ${
              isCompact ? "justify-center px-0" : ""
            }`}
          >
            <div className="relative shrink-0 flex items-center justify-center">
              <Bell className="h-4 w-4 shrink-0" />
              <span className="absolute -top-1.5 -right-1.5 min-w-3.5 h-3.5 px-0.5 bg-accent-amber-on-dark text-canopy-deep text-[9px] font-bold rounded-full flex items-center justify-center leading-none">
                {pendingInvites.length}
              </span>
            </div>
            {!isCompact && (
              <span className="ml-3 whitespace-nowrap truncate font-medium">
                {pendingInvites.length} Invitation{pendingInvites.length > 1 ? "s" : ""}
              </span>
            )}
          </button>
        )}

        <Link
          href="/support"
          onClick={onNavigate}
          aria-current={pathname.startsWith("/support") ? "page" : undefined}
          title={isCompact ? "Support & Docs" : undefined}
          className={`${utilityLinkClass(pathname.startsWith("/support"))} ${isCompact ? "justify-center px-0" : ""}`}
        >
          <LifeBuoy className="h-4 w-4 shrink-0" />
          {!isCompact && <span className="ml-3 truncate">Support &amp; Docs</span>}
        </Link>

        <Link
          href="/"
          onClick={onNavigate}
          title={isCompact ? "Home Overview" : undefined}
          className={`${utilityLinkClass(false)} ${isCompact ? "justify-center px-0" : ""}`}
        >
          <Home className="h-4 w-4 shrink-0" />
          {!isCompact && <span className="ml-3 truncate">Home Overview</span>}
        </Link>

        <Link
          href="/settings"
          onClick={onNavigate}
          aria-current={pathname.startsWith("/settings") ? "page" : undefined}
          title={isCompact ? "Settings" : undefined}
          className={`${utilityLinkClass(pathname.startsWith("/settings"))} ${isCompact ? "justify-center px-0" : ""}`}
        >
          <Settings className={`h-4 w-4 shrink-0 ${pathname.startsWith("/settings") ? "text-accent-amber-on-dark" : ""}`} />
          {!isCompact && <span className="ml-3 truncate">Settings</span>}
        </Link>

        <div className="w-full pt-1 mt-1 border-t border-white/10">
          <LogoutButton collapsed={isCompact} />
        </div>
      </div>
    </div>
  );
}

export function Sidebar() {
  const collapsed = useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsedSnapshot,
    getServerSidebarCollapsedSnapshot
  );
  const { pendingInvites } = useProject();
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const closeMobile = useCallback(() => {
    setMobileOpen(false);
    // Restore focus to the menu button for keyboard users
    setTimeout(() => menuButtonRef.current?.focus(), 0);
  }, []);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closeMobile();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, closeMobile]);

  const toggleCollapse = () => {
    setPersistedSidebarCollapsed(!collapsed);
  };

  return (
    <>
      {/* Mobile Top Bar (< md) */}
      <header className="md:hidden h-14 bg-canopy-deep text-white border-b border-white/10 px-4 flex items-center justify-between shrink-0 z-30">
        <Link
          href="/dashboard"
          className="flex items-center gap-2.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark"
        >
          <div className="h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm shadow-xs">
            W
          </div>
          <span className="font-heading font-semibold tracking-wide text-sm">WildlifeData</span>
        </Link>

        <button
          ref={menuButtonRef}
          type="button"
          onClick={() => setMobileOpen(true)}
          aria-label="Open navigation menu"
          aria-expanded={mobileOpen}
          aria-controls="mobile-nav-drawer"
          className="relative h-9 w-9 inline-flex items-center justify-center rounded-md text-white/85 hover:text-white hover:bg-white/10 outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark transition-colors"
        >
          <Menu className="h-5 w-5" />
          {pendingInvites.length > 0 && (
            <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-accent-amber-on-dark" />
          )}
        </button>
      </header>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div
          id="mobile-nav-drawer"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
          className="fixed inset-0 z-50 md:hidden flex"
        >
          <div
            aria-hidden="true"
            onClick={closeMobile}
            className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
          />
          <aside className="relative z-10 w-68 max-w-[82vw] h-full shadow-2xl border-r border-white/10">
            <SidebarContent
              collapsed={false}
              isMobile
              onNavigate={closeMobile}
            />
          </aside>
        </div>
      )}

      {/* Desktop Collapsible Rail (>= md) */}
      <aside
        className={`hidden md:flex flex-col h-full transition-[width] duration-200 ease-out shrink-0 z-10 border-r border-white/10 overflow-hidden ${
          collapsed ? "w-16" : "w-60"
        }`}
      >
        <SidebarContent
          collapsed={collapsed}
          onToggleCollapse={toggleCollapse}
        />
      </aside>
    </>
  );
}
