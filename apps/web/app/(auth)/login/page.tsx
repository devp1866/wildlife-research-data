"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useRouter } from "next/navigation";
import { TopographyBackground } from "@/components/topography-bg";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      // Map common auth errors to clear action-oriented copy
      if (error.message.includes("Invalid login credentials")) {
        setError("Invalid email or password. Verify details or register a new station.");
      } else {
        setError(error.message);
      }
      setLoading(false);
    } else {
      router.push("/dashboard");
    }
  };

  return (
    <div className="relative flex items-center justify-center min-h-screen bg-base px-4 py-8">
      {/* Signature topographic background */}
      <TopographyBackground />

      <Card className="relative z-10 w-full max-w-[400px] border-border-subtle bg-surface shadow-sm rounded-md">
        <CardHeader className="space-y-1">
          <div className="flex items-center justify-between">
            <CardTitle className="font-heading text-2xl text-foreground font-bold">Wildlife Research</CardTitle>
            <span className="font-mono text-[9px] text-text-secondary bg-surface-sunken px-1.5 py-0.5 rounded border border-border-subtle select-none">
              SECURE ACCESS
            </span>
          </div>
          <CardDescription className="text-text-secondary text-sm">
            Sign in to start ingestion and verify observations
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleLogin} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="email" className="text-xs font-semibold text-text-secondary">
                RESEARCHER EMAIL
              </Label>
              <Input
                id="email"
                type="email"
                placeholder="researcher@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="username"
                className="bg-surface-sunken border-border-subtle text-foreground focus-visible:ring-accent-forest"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between items-center">
                <Label htmlFor="password" className="text-xs font-semibold text-text-secondary">
                  STATION PASSWORD
                </Label>
              </div>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="bg-surface-sunken border-border-subtle text-foreground focus-visible:ring-accent-forest"
              />
            </div>
            
            {error && (
              <div className="p-3 bg-accent-rust/5 border border-accent-rust/30 rounded text-xs text-accent-rust font-medium leading-relaxed">
                {error}
              </div>
            )}

            <Button 
              type="submit" 
              className="w-full bg-accent-forest text-white hover:bg-accent-forest/90 transition-colors h-9" 
              disabled={loading}
            >
              {loading ? "Verifying Credentials..." : "Sign In"}
            </Button>
          </form>
        </CardContent>
        <CardFooter className="flex justify-center border-t border-border-subtle/50 pt-4">
          <p className="text-xs text-text-secondary">
            Need an account?{" "}
            <a href="/register" className="text-accent-forest font-medium hover:underline">
              Register here
            </a>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
