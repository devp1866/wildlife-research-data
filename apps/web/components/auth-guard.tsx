"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-client";

export function AuthGuard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!session) {
        router.push("/login");
      } else {
        setAuthorized(true);
      }
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || !session) {
        router.push("/login");
      } else {
        setAuthorized(true);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [router]);

  if (!authorized) {
    // Return a blank or loading state while verifying auth to prevent flash of content
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-base">
        <div className="animate-pulse h-8 w-8 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-sm">W</div>
      </div>
    );
  }

  return <>{children}</>;
}
