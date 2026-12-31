'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase-client';
import { safeRedirectPath } from '@/lib/utils';
import { TreePine, Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

function VerifyMFAContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeRedirectPath(searchParams.get('redirect'), '/dashboard');

  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const init = async () => {
      // Get the TOTP factor that needs to be verified
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error || !data?.totp?.length) {
        router.push(redirectTo);
        return;
      }
      const verified = data.totp.find((f: { status: string }) => f.status === 'verified');
      if (verified) {
        setFactorId(verified.id);
      } else {
        router.push(redirectTo);
      }
    };
    init();
  }, [router, redirectTo]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId || code.length < 6) return;
    setLoading(true);
    setError(null);

    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({ factorId });
      if (challengeError) throw challengeError;

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code,
      });
      if (verifyError) throw verifyError;

      router.push(redirectTo);
    } catch (err: unknown) {
      const e = err as Error;
      setError(e.message || 'Invalid code. Please try again.');
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh bg-base bg-topo-pattern flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="flex items-center justify-center gap-2.5 mb-7">
          <div className="h-9 w-9 rounded-md bg-accent-forest flex items-center justify-center shadow-xs">
            <TreePine className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-heading font-semibold text-foreground">WildlifeData</span>
        </div>

        <div className="bg-surface border border-border-subtle rounded-md p-6 sm:p-8 shadow-sm">
          <div className="h-12 w-12 rounded-md bg-accent-forest/10 flex items-center justify-center mx-auto mb-4">
            <ShieldCheck className="h-6 w-6 text-accent-forest" />
          </div>
          <h1 className="font-heading font-semibold text-xl text-foreground mb-1.5 text-center">
            Two-Factor Verification
          </h1>
          <p className="text-muted-foreground text-sm mb-6 text-center">
            Open your authenticator app and enter the 6-digit code for WildlifeData.
          </p>

          <form onSubmit={handleVerify} className="space-y-4">
            <div className="space-y-1.5 text-left">
              <Label htmlFor="mfa-code" className="text-sm font-medium text-foreground">
                6-digit verification code
              </Label>
              <Input
                id="mfa-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                maxLength={6}
                autoComplete="one-time-code"
                inputMode="numeric"
                className="h-11 font-mono tracking-[0.4em] text-center text-lg bg-surface-sunken border-border-subtle"
                autoFocus
              />
              {error && (
                <p role="alert" className="text-xs text-error bg-error/10 border border-error/25 rounded-md p-2.5 mt-2">
                  {error}
                </p>
              )}
              {code.length < 6 && !error && (
                <p className="text-xs text-muted-foreground">Enter all 6 digits to continue.</p>
              )}
            </div>

            <Button
              type="submit"
              disabled={code.length < 6 || loading}
              className="w-full h-10 bg-accent-forest hover:bg-canopy-mid text-white"
            >
              {loading ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Verifying...</>
              ) : (
                'Verify code'
              )}
            </Button>
          </form>
        </div>

        <div className="mt-6 text-center text-xs text-muted-foreground">
          <Link href="/login" className="hover:text-foreground transition-colors">&larr; Back to sign in</Link>
        </div>
      </div>
    </div>
  );
}

export default function VerifyMFAPage() {
  return (
    <Suspense fallback={
      <div className="min-h-dvh bg-base flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-accent-forest" />
      </div>
    }>
      <VerifyMFAContent />
    </Suspense>
  );
}
