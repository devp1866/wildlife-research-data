"use client";

import { useState, Suspense } from "react";
import { supabase } from "@/lib/supabase-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { safeRedirectPath } from "@/lib/utils";

function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
        if (aal && aal.nextLevel === "aal2" && aal.nextLevel !== aal.currentLevel) {
          router.push("/verify-mfa");
          return;
        }
      } catch {
        // MFA check failed non-fatally — proceed to dashboard
      }
      // Honour redirect param safely (prevent open redirect), fallback to /dashboard
      const destination = safeRedirectPath(searchParams.get("redirect"), "/dashboard");
      router.push(destination);
    }
  };

  return (
    <Card className="w-full max-w-sm shadow-sm border-border-subtle bg-surface">
      <CardContent className="pt-6">
        <form onSubmit={handleLogin} className="space-y-4">
          <div className="space-y-1.5 text-left">
            <Label htmlFor="email" className="text-sm font-medium text-foreground">
              Email address
            </Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              placeholder="researcher@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="h-10 bg-surface-sunken border-border-subtle"
            />
          </div>
          <div className="space-y-1.5 text-left">
            <Label htmlFor="password" className="text-sm font-medium text-foreground">
              Password
            </Label>
            <div className="relative">
              <Input
                id="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="h-10 pr-10 bg-surface-sunken border-border-subtle"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-1 rounded-sm"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          {error && (
            <p
              role="alert"
              className="text-sm text-error text-left bg-error/10 p-3 rounded-md border border-error/25"
            >
              {error}
            </p>
          )}
          <Button
            type="submit"
            className="w-full bg-accent-forest text-white hover:bg-canopy-mid h-10 font-medium mt-2"
            disabled={loading}
          >
            {loading ? (
              <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Signing in...</>
            ) : (
              "Sign in to workspace"
            )}
          </Button>
        </form>
      </CardContent>
      <CardFooter className="flex justify-center border-t border-border-subtle py-4 bg-surface-sunken/60">
        <p className="text-sm text-muted-foreground">
          Don&apos;t have an account?{" "}
          <Link href="/register" className="text-accent-forest font-medium hover:underline">
            Create free account
          </Link>
        </p>
      </CardFooter>
    </Card>
  );
}

export default function LoginPage() {
  return (
    <div className="flex flex-col items-center justify-center min-h-dvh bg-base bg-topo-pattern relative px-4 py-10">
      <div className="mb-7 flex flex-col items-center text-center">
        <div className="h-11 w-11 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-lg mb-4 shadow-xs">
          W
        </div>
        <h1 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
          Welcome back
        </h1>
        <p className="text-muted-foreground mt-1.5 text-sm max-w-sm">
          Sign in to your WildlifeData account to manage camera trap surveys.
        </p>
      </div>

      <Suspense fallback={<div className="w-full max-w-sm h-72 bg-surface border border-border-subtle rounded-md animate-pulse" />}>
        <LoginForm />
      </Suspense>

      <div className="mt-8 text-center text-xs text-muted-foreground">
        <Link href="/" className="hover:text-foreground transition-colors">&larr; Back to home</Link>
      </div>
    </div>
  );
}
