"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase-client";

export function AuthNavigation() {
  const [isLoggedIn, setIsLoggedIn] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setIsLoggedIn(!!session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      setIsLoggedIn(!!session);
    });

    return () => subscription.unsubscribe();
  }, []);

  // Return an empty placeholder while loading to prevent layout shift
  if (isLoggedIn === null) {
    return <div className="flex items-center gap-4 w-40 h-10" />;
  }

  if (isLoggedIn) {
    return (
      <div className="flex items-center gap-4">
        <Link href="/dashboard">
          <Button className="bg-accent-forest text-white hover:bg-accent-forest/90">
            Go to Dashboard
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-4">
      <Link href="/login">
        <Button variant="ghost" className="text-muted-foreground hover:text-foreground">Log in</Button>
      </Link>
      <Link href="/register">
        <Button className="bg-accent-forest text-white hover:bg-accent-forest/90">Get Started</Button>
      </Link>
    </div>
  );
}
