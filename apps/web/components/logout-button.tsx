"use client";

import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase-client";
import { useRouter } from "next/navigation";

export function LogoutButton() {
  const router = useRouter();

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  return (
    <Button 
      variant="ghost" 
      size="icon" 
      title="Log out" 
      onClick={handleLogout}
      className="w-full h-12 text-muted-foreground hover:text-error hover:bg-error/10"
    >
      <LogOut className="h-5 w-5" />
    </Button>
  );
}
