"use client";

import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase-client";
import { useRouter } from "next/navigation";

export function LogoutButton({ collapsed = false }: { collapsed?: boolean }) {
  const router = useRouter();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  return (
    <Button 
      variant="ghost" 
      title={collapsed ? "Log out" : undefined}
      onClick={handleLogout}
      className={`justify-start h-10 ${collapsed ? "w-10 px-0 justify-center rounded-md mx-auto" : "w-full px-3"} text-white/70 hover:text-white hover:bg-white/5`}
    >
      <LogOut className={`h-5 w-5 ${collapsed ? "" : "mr-3"}`} />
      {!collapsed && <span>Log out</span>}
    </Button>
  );
}
