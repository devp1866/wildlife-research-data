"use client";

import { useState } from "react";
import { LogOut, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase-client";
import { invalidateQueryCache } from "@/lib/query-cache";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

export function LogoutButton({ collapsed = false }: { collapsed?: boolean }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const handleLogout = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      invalidateQueryCache();
      if (typeof window !== "undefined") {
        try {
          Object.keys(localStorage)
            .filter((k) => k.startsWith("wildlife_"))
            .forEach((k) => localStorage.removeItem(k));
          Object.keys(sessionStorage)
            .filter((k) => k.startsWith("wildlife_"))
            .forEach((k) => sessionStorage.removeItem(k));
        } catch {
          // Non-fatal
        }
      }
      router.push("/login");
    } catch {
      toast.error("Failed to sign out. Please check your connection and try again.");
      setLoggingOut(false);
    }
  };

  return (
    <button
      type="button"
      disabled={loggingOut}
      title={collapsed ? "Log out" : undefined}
      aria-label={collapsed ? "Log out" : undefined}
      onClick={handleLogout}
      className={`flex items-center h-9 w-full px-2.5 rounded-md text-sm text-white/70 hover:text-white hover:bg-white/8 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-accent-amber-on-dark disabled:opacity-50 disabled:pointer-events-none ${
        collapsed ? "justify-center px-0" : ""
      }`}
    >
      {loggingOut ? (
        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
      ) : (
        <LogOut className="h-4 w-4 shrink-0" />
      )}
      {!collapsed && (
        <span className="ml-3 truncate whitespace-nowrap">
          {loggingOut ? "Signing out..." : "Log out"}
        </span>
      )}
    </button>
  );
}
