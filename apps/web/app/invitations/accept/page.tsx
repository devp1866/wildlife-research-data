'use client';

import { useState, useEffect, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase-client';
import { api } from '@/lib/api';
import { CheckCircle2, XCircle, Loader2, TreePine } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface InvitationDetails {
  id: string;
  project_id: string;
  email: string;
  role: string;
  status: string;
  projects?: { name: string };
}

function AcceptInviteContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const inviteId = searchParams.get('inviteId');

  const [invite, setInvite] = useState<InvitationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [acting, setActing] = useState<'accept' | 'reject' | null>(null);
  const [done, setDone] = useState<'accepted' | 'rejected' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        // Ensure user is authenticated (magic link should have signed them in)
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) {
          router.push(`/login?redirect=/invitations/accept?inviteId=${inviteId}`);
          return;
        }

        if (!inviteId) {
          setError('No invitation ID found. This link may be invalid.');
          return;
        }

        const res = await api.get(`/invitations/pending`);
        const pendingInvites: InvitationDetails[] = res.data;
        const found = pendingInvites.find((inv: InvitationDetails) => inv.id === inviteId);

        if (!found) {
          setError('This invitation was not found, has already been actioned, or does not belong to your account.');
          return;
        }

        setInvite(found);
      } catch (err) {
        setError('Failed to load invitation details. Please try again.');
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [inviteId, router]);

  const handleAccept = async () => {
    if (!invite) return;
    setActing('accept');
    try {
      await api.post(`/invitations/${invite.id}/accept`);
      setDone('accepted');
      setTimeout(() => router.push('/dashboard'), 2000);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { error?: { message?: string } } } };
      setError(e.response?.data?.error?.message || 'Failed to accept invitation');
      setActing(null);
    }
  };

  const handleReject = async () => {
    if (!invite) return;
    setActing('reject');
    try {
      await api.post(`/invitations/${invite.id}/reject`);
      setDone('rejected');
      setTimeout(() => router.push('/dashboard'), 2000);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { error?: { message?: string } } } };
      setError(e.response?.data?.error?.message || 'Failed to decline invitation');
      setActing(null);
    }
  };

  return (
    <div className="min-h-dvh bg-base bg-topo-pattern flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="flex items-center justify-center gap-2.5 mb-7">
          <div className="h-9 w-9 rounded-md bg-accent-forest flex items-center justify-center shadow-xs">
            <TreePine className="h-5 w-5 text-white" />
          </div>
          <span className="text-xl font-heading font-semibold text-foreground">WildlifeData</span>
        </div>

        <div className="bg-surface border border-border-subtle rounded-md p-6 sm:p-8 shadow-sm">
          {loading && (
            <div className="flex flex-col items-center gap-3 py-6">
              <Loader2 className="h-7 w-7 animate-spin text-accent-forest" />
              <p className="text-muted-foreground text-sm">Loading invitation...</p>
            </div>
          )}

          {error && !loading && (
            <div role="alert" className="flex flex-col items-center gap-4 py-4 text-center">
              <XCircle className="h-11 w-11 text-error" />
              <div>
                <h1 className="font-heading font-semibold text-lg text-foreground mb-1.5">Invitation Not Found</h1>
                <p className="text-muted-foreground text-sm">{error}</p>
              </div>
              <Button
                variant="outline"
                onClick={() => router.push('/dashboard')}
                className="border-border-subtle mt-1"
              >
                Go to Dashboard
              </Button>
            </div>
          )}

          {done === 'accepted' && (
            <div role="status" className="flex flex-col items-center gap-3 py-4 text-center">
              <CheckCircle2 className="h-11 w-11 text-accent-forest" />
              <div>
                <h1 className="font-heading font-semibold text-lg text-foreground mb-1">Welcome aboard</h1>
                <p className="text-muted-foreground text-sm">
                  You&apos;ve joined <strong>{invite?.projects?.name || 'the project'}</strong> as {invite?.role?.replace('_', ' ')}.
                </p>
                <p className="text-xs text-muted-foreground mt-2">Redirecting to dashboard...</p>
              </div>
            </div>
          )}

          {done === 'rejected' && (
            <div role="status" className="flex flex-col items-center gap-3 py-4 text-center">
              <div className="h-11 w-11 rounded-md bg-surface-sunken flex items-center justify-center">
                <XCircle className="h-7 w-7 text-muted-foreground" />
              </div>
              <div>
                <h1 className="font-heading font-semibold text-lg text-foreground mb-1">Invitation declined</h1>
                <p className="text-muted-foreground text-sm">No membership was created.</p>
                <p className="text-xs text-muted-foreground mt-2">Redirecting to dashboard...</p>
              </div>
            </div>
          )}

          {invite && !done && !error && (
            <div>
              <h1 className="font-heading font-semibold text-xl text-foreground mb-1.5">
                Project Invitation
              </h1>
              <p className="text-muted-foreground text-sm mb-5">
                You have been invited to join a research project.
              </p>

              <div className="bg-surface-sunken rounded-md p-4 border border-border-subtle mb-5 space-y-3">
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Project</span>
                  <span className="text-sm font-semibold text-foreground break-words">
                    {invite.projects?.name || '—'}
                  </span>
                </div>
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Role</span>
                  <span className="text-sm font-semibold text-accent-forest capitalize">
                    {invite.role.replace('_', ' ')}
                  </span>
                </div>
                <div className="flex flex-wrap justify-between items-center gap-2">
                  <span className="text-xs text-muted-foreground uppercase tracking-wider font-medium">Invited email</span>
                  <span className="text-sm font-mono text-muted-foreground break-all">{invite.email}</span>
                </div>
              </div>

              <p className="text-xs text-muted-foreground mb-5 leading-relaxed">
                Accepting this invitation grants you <strong>{invite.role.replace('_', ' ')}</strong> access
                to <strong>{invite.projects?.name || 'this project'}</strong>. You can leave the project at any time from Settings.
              </p>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <Button
                  onClick={handleAccept}
                  disabled={acting !== null}
                  className="flex-1 bg-accent-forest hover:bg-canopy-mid text-white"
                >
                  {acting === 'accept' ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Joining...</>
                  ) : (
                    <><CheckCircle2 className="h-4 w-4 mr-2" /> Accept Invitation</>
                  )}
                </Button>
                <Button
                  onClick={handleReject}
                  disabled={acting !== null}
                  variant="outline"
                  className="flex-1 border-border-subtle text-foreground hover:bg-surface-sunken"
                >
                  {acting === 'reject' ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" /> Declining...</>
                  ) : (
                    'Decline'
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense fallback={
      <div className="min-h-dvh bg-base flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-accent-forest" />
      </div>
    }>
      <AcceptInviteContent />
    </Suspense>
  );
}
