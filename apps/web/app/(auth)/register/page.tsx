"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { useRouter } from "next/navigation";
import { TopographyBackground } from "@/components/topography-bg";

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
    
    // Simple password criteria check before calling API
    if (password.length < 6) {
      setError("Password too short. Provide at least 6 characters for security.");
      setLoading(false);
      return;
    }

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
        setSuccess("Registration successful! Verify the confirmation link sent to your email.");
        setLoading(false);
      }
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
            <span className="font-mono text-[9px] text-accent-forest bg-accent-forest/5 px-1.5 py-0.5 rounded border border-accent-forest/20 select-none">
              NEW REGISTRATION
            </span>
          </div>
          <CardDescription className="text-text-secondary text-sm">
            Create a new research researcher identity
          </CardDescription>
        </CardHeader>
        <CardContent>
          {success ? (
            <div className="p-4 mb-4 text-xs font-medium text-accent-forest bg-accent-forest/5 border border-accent-forest/20 rounded-md leading-relaxed">
              {success}
            </div>
          ) : (
            <form onSubmit={handleRegister} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="fullName" className="text-xs font-semibold text-text-secondary">
                  FULL NAME
                </Label>
                <Input
                  id="fullName"
                  type="text"
                  placeholder="Jane Doe"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  autoComplete="name"
                  className="bg-surface-sunken border-border-subtle text-foreground focus-visible:ring-accent-forest"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="email" className="text-xs font-semibold text-text-secondary">
                  EMAIL ADDRESS
                </Label>
                <Input
                  id="email"
                  type="email"
                  placeholder="researcher@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoComplete="email"
                  className="bg-surface-sunken border-border-subtle text-foreground focus-visible:ring-accent-forest"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="password" className="text-xs font-semibold text-text-secondary">
                  CHOOSE PASSWORD
                </Label>
                <Input
                  id="password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  autoComplete="new-password"
                  className="bg-surface-sunken border-border-subtle text-foreground focus-visible:ring-accent-forest"
                />
                <p className="text-[10px] text-text-secondary">
                  Must be at least 6 characters.
                </p>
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
                {loading ? "Creating Identity..." : "Create Account"}
              </Button>
            </form>
          )}
        </CardContent>
        <CardFooter className="flex justify-center border-t border-border-subtle/50 pt-4">
          <p className="text-xs text-text-secondary">
            Already have an account?{" "}
            <a href="/login" className="text-accent-forest font-medium hover:underline">
              Sign in
            </a>
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
