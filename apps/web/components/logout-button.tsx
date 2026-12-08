"use client";

import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase-client";
import { invalidateQueryCache } from "@/lib/query-cache";
import { useRouter } from "next/navigation";

export function LogoutButton({ collapsed = false }: { collapsed?: boolean }) {
  const router = useRouter();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    invalidateQueryCache();
    if (typeof window !== 'undefined') {
      try {
        Object.keys(localStorage)
          .filter(k => k.startsWith('wildlife_'))
          .forEach(k => localStorage.removeItem(k));
        Object.keys(sessionStorage)
          .filter(k => k.startsWith('wildlife_'))
          .forEach(k => sessionStorage.removeItem(k));
      } catch {
        // Non-fatal
      }
    }
    router.push("/login");
  };

  return (
    <Button
      variant="ghost"
      title={collapsed ? "Log out" : undefined}
      onClick={handleLogout}
      className="justify-start h-10 w-full px-2.5 rounded-lg text-white/70 hover:text-white hover:bg-white/5 overflow-hidden"
    >
      <div className="shrink-0 flex items-center justify-center">
        <LogOut className="h-5 w-5 shrink-0" />
      </div>
      <span className={`ml-3 whitespace-nowrap overflow-hidden transition-all duration-150 ${
        collapsed ? "w-0 opacity-0 pointer-events-none" : "w-auto opacity-100"
      }`}>
        Log out
      </span>
    </Button>
  );
}
