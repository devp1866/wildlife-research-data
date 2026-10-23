"use client";

import { useState, Suspense } from "react";
import { supabase } from "@/lib/supabase-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();
  const searchParams = useSearchParams();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      // Check if MFA is required
      try {
        const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aal && aal.nextLevel === 'aal2' && aal.nextLevel !== aal.currentLevel) {
          router.push('/verify-mfa');
          return;
        }
      } catch {
        // MFA check failed non-fatally — proceed to dashboard
      }
      // Honour redirect param (e.g. bounced from auth-guarded page), fallback to /dashboard
      const redirect = searchParams.get('redirect');
      const destination = redirect && redirect.startsWith('/') ? redirect : '/dashboard';
      router.push(destination);
    }
  };

  return (
    <Card className="w-full max-w-100 shadow-xl border-border-subtle bg-surface/90 backdrop-blur-md">
      <CardContent className="pt-8">
        <form onSubmit={handleLogin} className="space-y-5">
          <div className="space-y-2 text-left">
            <Label htmlFor="email" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Email Address</Label>
            <Input
              id="email"
              type="email"
              placeholder="researcher@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="h-12 bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest/50"
            />
          </div>
          <div className="space-y-2 text-left">
            <div className="flex items-center justify-between">
              <Label htmlFor="password" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Password</Label>
            </div>
            <Input
              id="password"
              type="password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="h-12 bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest/50"
            />
          </div>
          {error && <p className="text-sm text-error text-left bg-error/10 p-3 rounded-md border border-error/20">{error}</p>}
          <Button type="submit" className="w-full bg-accent-forest text-white hover:bg-accent-forest/90 h-12 font-medium mt-2 shadow-lg shadow-accent-forest/20" disabled={loading}>
            {loading ? "Signing In..." : "Sign In to Workspace"}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="flex justify-center border-t border-border-subtle py-6 bg-surface-sunken/50 rounded-b-xl">
        <p className="text-sm text-muted-foreground">
          Don&apos;t have an account? <Link href="/register" className="text-accent-forest font-medium hover:underline">Create free account</Link>
        </p>
      </CardFooter>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-base relative overflow-hidden px-4">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-accent-forest/10 via-base to-base -z-10" />
      
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="h-12 w-12 bg-accent-forest rounded-xl flex items-center justify-center text-white font-heading font-bold text-xl mb-4 shadow-lg shadow-accent-forest/20">
          W
        </div>
        <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground">Welcome back</h1>
        <p className="text-muted-foreground mt-2 text-sm max-w-sm">
          Sign in to your Wildlife Research account to manage camera trap data.
        </p>
      </div>

      <Suspense fallback={<div className="w-full max-w-100 h-64 bg-surface/50 rounded-xl animate-pulse" />}>
        <LoginForm />
      </Suspense>
      
      <div className="mt-12 text-center text-xs text-muted-foreground">
        <Link href="/" className="hover:text-foreground transition-colors">&larr; Back to home</Link>
      </div>
    </div>
  );
}
