"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { CheckCircle2, Eye, EyeOff, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccess(null);

    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          full_name: fullName,
        },
      },
    });

    if (error) {
      setError(error.message);
      setLoading(false);
    } else {
      if (data.session) {
        // Email confirmation is disabled on the Supabase project
        router.push("/dashboard");
      } else {
        // Email confirmation is enabled
        setSuccess("Account created. Check your email for a verification link, then sign in.");
        setLoading(false);
      }
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-dvh bg-base bg-topo-pattern relative px-4 py-10">
      <div className="mb-7 flex flex-col items-center text-center">
        <div className="h-11 w-11 bg-accent-forest rounded-md flex items-center justify-center text-white font-heading font-bold text-lg mb-4 shadow-xs">
          W
        </div>
        <h1 className="font-heading text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
          Create an account
        </h1>
        <p className="text-muted-foreground mt-1.5 text-sm max-w-sm">
          Join WildlifeData to organize and analyze camera trap surveys.
        </p>
      </div>

      <Card className="w-full max-w-sm shadow-sm border-border-subtle bg-surface">
        <CardContent className="pt-6">
          {success ? (
            <div role="status" className="p-4 text-sm text-foreground bg-accent-forest/10 border border-accent-forest/25 rounded-md text-center space-y-3">
              <CheckCircle2 className="h-8 w-8 text-accent-forest mx-auto" />
              <p>{success}</p>
              <Link
                href="/login"
                className="inline-flex items-center justify-center px-4 py-2 text-sm font-medium rounded-md bg-accent-forest text-white hover:bg-canopy-mid transition-colors"
              >
                Go to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="space-y-1.5 text-left">
                <Label htmlFor="fullName" className="text-sm font-medium text-foreground">
                  Full name
                </Label>
                <Input
                  id="fullName"
                  type="text"
                  autoComplete="name"
                  placeholder="Jane Doe"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  className="h-10 bg-surface-sunken border-border-subtle"
                />
              </div>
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
                    autoComplete="new-password"
                    placeholder="Choose a strong password"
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
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Creating account...</>
                ) : (
                  "Create account"
                )}
              </Button>
            </form>
          )}
        </CardContent>
        <CardFooter className="flex justify-center border-t border-border-subtle py-4 bg-surface-sunken/60">
          <p className="text-sm text-muted-foreground">
            Already have an account?{" "}
            <Link href="/login" className="text-accent-forest font-medium hover:underline">
              Sign in instead
            </Link>
          </p>
        </CardFooter>
      </Card>

      <div className="mt-8 text-center text-xs text-muted-foreground">
        <Link href="/" className="hover:text-foreground transition-colors">&larr; Back to home</Link>
      </div>
    </div>
  );
}
