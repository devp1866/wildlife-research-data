'use client';

import { useState, useEffect } from 'react';
import { supabase } from '@/lib/supabase-client';
import { Shield, ShieldCheck, Smartphone, Loader2, AlertTriangle, Eye, EyeOff, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import Image from 'next/image';

type MFAStatus = 'loading' | 'not_enrolled' | 'enrolled';
type EnrollStep = 'idle' | 'loading_qr' | 'qr_shown' | 'verifying' | 'done';

interface TOTPFactor {
  id: string;
  friendly_name?: string | null;
  factor_type: 'totp';
  status: 'verified' | 'unverified';
  created_at: string;
  updated_at: string;
  totp?: {
    qr_code: string;
    secret: string;
    uri: string;
  };
}

export default function SecuritySettingsPage() {
  const [mfaStatus, setMFAStatus] = useState<MFAStatus>('loading');
  const [enrolledFactor, setEnrolledFactor] = useState<TOTPFactor | null>(null);
  const [enrollStep, setEnrollStep] = useState<EnrollStep>('idle');
  const [enrollingFactor, setEnrollingFactor] = useState<{ id: string; qr_code: string; secret: string } | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [unenrolling, setUnenrolling] = useState(false);

  const loadMFAStatus = async () => {
    try {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;

      const totp = data.totp as TOTPFactor[] | undefined;
      const verified = totp?.find(f => f.status === 'verified');
      if (verified) {
        setEnrolledFactor(verified);
        setMFAStatus('enrolled');
      } else {
        setMFAStatus('not_enrolled');
      }
    } catch (err) {
      console.error('[2FA] Failed to load MFA status:', err);
      setMFAStatus('not_enrolled');
    }
  };

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) void loadMFAStatus();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleEnroll = async () => {
    setEnrollStep('loading_qr');
    try {
      const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
      if (error) throw error;
      setEnrollingFactor({
        id: data.id,
        qr_code: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setEnrollStep('qr_shown');
    } catch (err: unknown) {
      const e = err as Error;
      toast.error(e.message || 'Failed to start 2FA setup');
      setEnrollStep('idle');
    }
  };

  const handleVerify = async () => {
    if (!enrollingFactor || verifyCode.length < 6) return;
    setEnrollStep('verifying');
    try {
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId: enrollingFactor.id,
      });
      if (challengeError) throw challengeError;

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId: enrollingFactor.id,
        challengeId: challenge.id,
        code: verifyCode,
      });
      if (verifyError) throw verifyError;

      toast.success('Two-factor authentication enabled');
      setEnrollStep('done');
      setVerifyCode('');
      setEnrollingFactor(null);
      await loadMFAStatus();
    } catch (err: unknown) {
      const e = err as Error;
      toast.error(e.message || 'Verification failed. Check the code and try again.');
      setEnrollStep('qr_shown');
    }
  };

  const handleCancelEnroll = async () => {
    if (enrollingFactor) {
      // Clean up the unverified factor
      await supabase.auth.mfa.unenroll({ factorId: enrollingFactor.id });
    }
    setEnrollingFactor(null);
    setEnrollStep('idle');
    setVerifyCode('');
  };

  const handleUnenroll = async () => {
    if (!enrolledFactor) return;
    if (!confirm('Are you sure you want to disable two-factor authentication? Your account will be less secure.')) return;
    setUnenrolling(true);
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: enrolledFactor.id });
      if (error) throw error;
      toast.success('Two-factor authentication disabled');
      setEnrolledFactor(null);
      setMFAStatus('not_enrolled');
    } catch (err: unknown) {
      const e = err as Error;
      toast.error(e.message || 'Failed to disable 2FA');
    } finally {
      setUnenrolling(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Security</h2>
        <p className="text-muted-foreground mt-1">Manage your account security settings.</p>
      </div>

      {/* 2FA Card */}
      <div className="bg-surface border border-border-subtle rounded-xl p-6">
        <div className="flex items-start gap-4">
          <div className="h-10 w-10 rounded-lg bg-accent-forest/10 flex items-center justify-center shrink-0">
            {mfaStatus === 'enrolled' ? (
              <ShieldCheck className="h-5 w-5 text-accent-forest" />
            ) : (
              <Shield className="h-5 w-5 text-muted-foreground" />
            )}
          </div>
          <div className="flex-1">
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-semibold text-sm">Two-Factor Authentication (2FA)</h3>
              {mfaStatus === 'enrolled' && (
                <span className="text-xs bg-accent-forest/10 text-accent-forest px-2 py-0.5 rounded-full font-medium">Enabled</span>
              )}
              {mfaStatus === 'not_enrolled' && (
                <span className="text-xs bg-surface-sunken text-muted-foreground px-2 py-0.5 rounded-full">Not enabled</span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mb-4">
              Use an authenticator app (Google Authenticator, Authy, 1Password, etc.) to generate 
              a one-time code each time you sign in.
            </p>

            {mfaStatus === 'loading' && (
              <div className="flex items-center gap-2 text-muted-foreground text-xs">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading...
              </div>
            )}

            {mfaStatus === 'enrolled' && (
              <Button
                variant="outline"
                size="sm"
                onClick={handleUnenroll}
                disabled={unenrolling}
                className="border-error/30 text-error hover:bg-error/5 hover:text-error text-xs"
              >
                {unenrolling ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Disabling…</> : 'Disable 2FA'}
              </Button>
            )}

            {mfaStatus === 'not_enrolled' && enrollStep === 'idle' && (
              <Button
                size="sm"
                onClick={handleEnroll}
                className="bg-accent-forest hover:bg-accent-forest/90 text-white text-xs"
              >
                <Smartphone className="h-3.5 w-3.5 mr-1.5" /> Enable 2FA
              </Button>
            )}

            {/* QR Code Step */}
            {(enrollStep === 'loading_qr') && (
              <div className="flex items-center gap-2 text-muted-foreground text-xs mt-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Generating QR code…
              </div>
            )}

            {enrollStep === 'qr_shown' && enrollingFactor && (
              <div className="mt-4 space-y-4">
                <div className="bg-surface-sunken rounded-lg p-4 border border-border-subtle">
                  <p className="text-xs font-medium text-foreground mb-3">
                    Step 1: Scan this QR code with your authenticator app
                  </p>
                  <div className="flex justify-center mb-3">
                    <div className="bg-white p-3 rounded-md border border-border-subtle inline-block">
                      {/* QR code is a data URI from Supabase */}
                      <Image 
                        src={enrollingFactor.qr_code} 
                        alt="2FA QR Code" 
                        width={160}
                        height={160}
                        className="block"
                      />
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground text-center mb-2">
                    Can&apos;t scan? Use this secret key instead:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs font-mono bg-surface rounded px-2 py-1.5 border border-border-subtle overflow-x-auto">
                      {showSecret ? enrollingFactor.secret : '•'.repeat(enrollingFactor.secret.length)}
                    </code>
                    <button
                      onClick={() => setShowSecret(!showSecret)}
                      className="p-1.5 text-muted-foreground hover:text-foreground"
                    >
                      {showSecret ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                    <button
                      onClick={() => { navigator.clipboard.writeText(enrollingFactor.secret); toast.success('Copied'); }}
                      className="p-1.5 text-muted-foreground hover:text-foreground"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div>
                  <Label htmlFor="totp-code" className="text-xs font-medium">
                    Step 2: Enter the 6-digit code from your app to verify
                  </Label>
                  <div className="flex gap-2 mt-2">
                    <Input
                      id="totp-code"
                      value={verifyCode}
                      onChange={e => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                      maxLength={6}
                      className="font-mono tracking-[0.3em] text-center w-40 bg-surface-sunken border-border-subtle"
                      onKeyDown={e => e.key === 'Enter' && handleVerify()}
                    />
                    <Button
                      onClick={handleVerify}
                      disabled={verifyCode.length < 6}
                      className="bg-accent-forest hover:bg-accent-forest/90 text-white text-xs"
                    >
                      Verify & Enable
                    </Button>
                    <Button
                      variant="outline"
                      onClick={handleCancelEnroll}
                      className="border-border-subtle text-xs"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {enrollStep === 'verifying' && (
              <div className="flex items-center gap-2 text-muted-foreground text-xs mt-4">
                <Loader2 className="h-4 w-4 animate-spin" /> Verifying code…
              </div>
            )}
          </div>
        </div>

        {mfaStatus === 'not_enrolled' && enrollStep === 'idle' && (
          <div className="mt-4 flex items-start gap-2 bg-warning/5 border border-warning/20 rounded-lg px-3 py-2">
            <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
            <p className="text-xs text-muted-foreground">
              Your account does not have 2FA enabled. We recommend enabling it to protect your research data.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
