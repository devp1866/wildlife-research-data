"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { useRouter } from "next/navigation";
import Link from "next/link";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
        setSuccess("Registration successful! Please check your email to verify your account.");
        setLoading(false);
      }
    }
  };

  return (
    <div className="flex flex-col items-center justify-center min-h-screen bg-base relative overflow-hidden px-4 py-12">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,var(--tw-gradient-stops))] from-accent-forest/10 via-base to-base -z-10" />
      
      <div className="mb-8 flex flex-col items-center text-center">
        <div className="h-12 w-12 bg-accent-forest rounded-xl flex items-center justify-center text-white font-heading font-bold text-xl mb-4 shadow-lg shadow-accent-forest/20">
          W
        </div>
        <h1 className="font-heading text-3xl font-bold tracking-tight text-foreground">Create an account</h1>
        <p className="text-muted-foreground mt-2 text-sm max-w-sm">
          Join Wildlife Research to analyze your camera trap data with AI.
        </p>
      </div>

      <Card className="w-full max-w-100 shadow-xl border-border-subtle bg-surface/90 backdrop-blur-md">
        <CardContent className="pt-8">
          {success ? (
            <div className="p-4 mb-4 text-sm text-accent-forest bg-accent-forest/10 border border-accent-forest/20 rounded-lg text-center">
              {success}
            </div>
          ) : (
            <form onSubmit={handleRegister} className="space-y-5">
              <div className="space-y-2 text-left">
                <Label htmlFor="fullName" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Full Name</Label>
                <Input
                  id="fullName"
                  type="text"
                  placeholder="Jane Doe"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  className="h-12 bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest/50"
                />
              </div>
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
                <Label htmlFor="password" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Password</Label>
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
                {loading ? "Creating Account..." : "Create Account"}
              </Button>
            </form>
          )}
        </CardContent>
        <CardFooter className="flex justify-center border-t border-border-subtle py-6 bg-surface-sunken/50 rounded-b-xl">
          <p className="text-sm text-muted-foreground">
            Already have an account? <Link href="/login" className="text-accent-forest font-medium hover:underline">Sign in instead</Link>
          </p>
        </CardFooter>
      </Card>
      
      <div className="mt-12 text-center text-xs text-muted-foreground">
        <Link href="/" className="hover:text-foreground transition-colors">&larr; Back to home</Link>
      </div>
    </div>
  );
}
