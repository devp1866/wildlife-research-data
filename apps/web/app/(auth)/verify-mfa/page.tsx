'use client';

import { useState, useEffect, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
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
        // No 2FA factor — redirect to intended destination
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
    <div className="min-h-screen bg-base flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="flex items-center justify-center gap-3 mb-8">
          <div className="h-10 w-10 rounded-xl bg-accent-forest flex items-center justify-center">
            <TreePine className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-heading font-semibold text-primary">WildlifeData</span>
        </div>

        <div className="bg-surface border border-border-subtle rounded-xl p-8 shadow-sm text-center">
          <div className="h-14 w-14 rounded-full bg-accent-forest/10 flex items-center justify-center mx-auto mb-4">
            <ShieldCheck className="h-7 w-7 text-accent-forest" />
          </div>
          <h1 className="font-heading font-semibold text-xl text-primary mb-2">
            Two-Factor Verification
          </h1>
          <p className="text-muted-foreground text-sm mb-6">
            Open your authenticator app and enter the 6-digit code for WildlifeData.
          </p>

          <form onSubmit={handleVerify} className="space-y-4">
            <div>
              <Label htmlFor="mfa-code" className="sr-only">Verification Code</Label>
              <Input
                id="mfa-code"
                value={code}
                onChange={e => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                maxLength={6}
                autoComplete="one-time-code"
                inputMode="numeric"
                className="font-mono tracking-[0.5em] text-center text-lg bg-surface-sunken border-border-subtle focus-visible:ring-accent-forest"
                autoFocus
              />
              {error && <p className="text-xs text-error mt-2">{error}</p>}
            </div>

            <Button
              type="submit"
              disabled={code.length < 6 || loading}
              className="w-full bg-accent-forest hover:bg-accent-forest/90 text-white"
            >
              {loading ? (
                <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Verifying…</>
              ) : (
                'Verify'
              )}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function VerifyMFAPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-base flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-accent-forest" />
      </div>
    }>
      <VerifyMFAContent />
    </Suspense>
  );
}
