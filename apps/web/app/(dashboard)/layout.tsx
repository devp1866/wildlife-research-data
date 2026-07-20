"use client";

import { FC, useEffect, useState } from "react";
import { FolderOpen, Settings, CheckCircle2, Home, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase-client";

export const DashboardLayout: FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname();
  const router = useRouter();
  const [checkingAuth, setCheckingAuth] = useState(true);

  useEffect(() => {
    let mounted = true;

    // Check active session
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.push("/login");
      } else {
        if (mounted) setCheckingAuth(false);
      }
    });

    // Listen for auth state changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        router.push("/login");
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [router]);

  const handleSignOut = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  const navItems = [
    { href: "/dashboard", label: "Dashboard", icon: Home },
    { href: "/explorer", label: "Explorer", icon: FolderOpen },
    { href: "/review", label: "Needs Review", icon: CheckCircle2 },
    { href: "/settings", label: "Settings", icon: Settings },
  ];

  if (checkingAuth) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-base text-text-secondary">
        <div className="h-8 w-8 animate-spin text-accent-forest mb-2 border-2 border-accent-forest border-t-transparent rounded-full" />
        <p className="text-xs font-mono tracking-wider">VERIFYING SECURE SESSION...</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col md:flex-row h-screen overflow-hidden bg-base text-foreground">
      {/* Desktop Sidebar Navigation (visible on md screens and up) */}
      <aside className="hidden md:flex w-16 bg-surface border-r border-border-subtle flex-col items-center py-4 shrink-0 z-10">
        <div className="h-10 w-10 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold mb-8 select-none">
          W
        </div>
        
        <nav className="flex-1 flex flex-col gap-3 w-full px-2">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
            
            return (
              <Link key={item.href} href={item.href} className="w-full">
                <Button
                  variant="ghost"
                  size="icon"
                  title={item.label}
                  className={cn(
                    "w-full h-10 rounded-md transition-colors",
                    isActive 
                      ? "text-accent-forest bg-surface-sunken" 
                      : "text-text-secondary hover:text-accent-forest hover:bg-surface-sunken"
                  )}
                >
                  <Icon className="h-5 w-5" />
                  <span className="sr-only">{item.label}</span>
                </Button>
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-3 w-full px-2 items-center">
          <div 
            className="h-9 w-9 bg-surface-sunken rounded-full border border-border-subtle flex items-center justify-center text-[10px] font-mono font-bold text-text-secondary select-none"
            title="User Profile Status"
          >
            US
          </div>
          <Button
            variant="ghost"
            size="icon"
            title="Log Out"
            onClick={handleSignOut}
            className="w-full h-10 rounded-md text-text-secondary hover:text-accent-rust hover:bg-surface-sunken"
          >
            <LogOut className="h-5 w-5" />
            <span className="sr-only">Log Out</span>
          </Button>
        </div>
      </aside>

      {/* Mobile Bottom Navigation Bar (visible below md screens) */}
      <nav 
        className="md:hidden fixed bottom-0 left-0 right-0 h-16 bg-surface border-t border-border-subtle flex justify-around items-center z-50 px-4"
        aria-label="Mobile Navigation"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || (item.href !== "/dashboard" && pathname.startsWith(item.href));
          
          return (
            <Link key={item.href} href={item.href} className="flex flex-col items-center justify-center flex-1 py-1 h-full">
              <Button
                variant="ghost"
                size="icon"
                className={cn(
                  "w-12 h-10 rounded-md transition-colors",
                  isActive 
                    ? "text-accent-forest bg-surface-sunken" 
                    : "text-text-secondary hover:text-accent-forest"
                )}
              >
                <Icon className="h-5 w-5" />
                <span className="sr-only">{item.label}</span>
              </Button>
            </Link>
          );
        })}
        <Button
          variant="ghost"
          size="icon"
          onClick={handleSignOut}
          className="w-12 h-10 rounded-md text-text-secondary hover:text-accent-rust"
        >
          <LogOut className="h-5 w-5" />
          <span className="sr-only">Log Out</span>
        </Button>
      </nav>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 pb-16 md:pb-0 overflow-hidden relative">
        {children}
      </main>
    </div>
  );
}

export default DashboardLayout;
