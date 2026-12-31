"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase-client";
import { exportPersonalData, deleteMyAccount } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Download, Trash2, AlertTriangle } from "lucide-react";

export default function ProfileSettingsPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (user) {
        setEmail(user.email || "");
        setDisplayName(user.user_metadata?.full_name || user.user_metadata?.display_name || "");
      }
      setLoading(false);
    });
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const { error } = await supabase.auth.updateUser({
        data: { full_name: displayName } // unified key — matches syncUser on API side
      });
      if (error) throw error;
      setMessage({ type: 'success', text: 'Profile updated successfully.' });
    } catch (err: unknown) {
      const e = err as { message?: string };
      setMessage({ type: 'error', text: e.message || 'Failed to update profile.' });
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordReset = async () => {
    if (!email) return;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/update-password`,
      });
      if (error) throw error;
      setMessage({ type: 'success', text: 'Password reset email sent.' });
    } catch (err: unknown) {
      const e = err as { message?: string };
      setMessage({ type: 'error', text: e.message || 'Failed to send reset email.' });
    }
  };

  const handleExportMyData = async () => {
    setExporting(true);
    setMessage(null);
    try {
      const blob = await exportPersonalData();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wildlifedata-personal-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMessage({ type: 'success', text: 'Personal data export downloaded.' });
    } catch (err: unknown) {
      const e = err as { message?: string };
      setMessage({ type: 'error', text: e.message || 'Failed to export personal data.' });
    } finally {
      setExporting(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') return;
    setDeletingAccount(true);
    setMessage(null);
    try {
      await deleteMyAccount('DELETE');
      await supabase.auth.signOut();
      if (typeof window !== 'undefined') {
        Object.keys(localStorage)
          .filter(k => k.startsWith('wildlife_'))
          .forEach(k => localStorage.removeItem(k));
      }
      router.push('/login');
    } catch (err: unknown) {
      const e = err as { message?: string };
      setDeleteModalOpen(false);
      setDeleteConfirmText('');
      setMessage({ type: 'error', text: e.message || 'Failed to delete account.' });
    } finally {
      setDeletingAccount(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-2xl space-y-4 animate-pulse">
        <div className="h-7 w-44 bg-surface-sunken rounded-md" />
        <div className="h-52 bg-surface border border-border-subtle rounded-md" />
        <div className="h-24 bg-surface border border-border-subtle rounded-md" />
      </div>
    );
  }

  return (
    <div className="max-w-2xl">
      <h2 className="text-xl font-heading font-semibold mb-6">Profile Settings</h2>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 text-sm rounded-md mb-6 border ${message.type === 'success' ? 'bg-success/10 border-success/25 text-success' : 'bg-error/10 border-error/25 text-error'}`}
        >
          {message.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-5 bg-surface border border-border-subtle rounded-md p-5 sm:p-6">
        <div className="space-y-1.5">
          <Label htmlFor="profile-email">Email (Read-only)</Label>
          <Input id="profile-email" value={email} disabled className="bg-surface-sunken opacity-70" />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="profile-display-name">Display Name</Label>
          <Input
            id="profile-display-name"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Jane Doe"
          />
        </div>

        <Button type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Save Profile'}
        </Button>
      </form>

      <div className="mt-8 border-t border-border-subtle pt-8">
        <h3 className="text-lg font-heading font-semibold mb-4">Security</h3>
        <div className="bg-surface border border-border-subtle rounded-md p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="font-medium">Password</h4>
            <p className="text-sm text-muted-foreground mt-1 break-all">Send a password reset email to {email}</p>
          </div>
          <Button variant="outline" onClick={handlePasswordReset} className="shrink-0">
            Reset Password
          </Button>
        </div>
      </div>

      {/* GDPR / India DPDP Data Subject Rights */}
      <div className="mt-8 border-t border-border-subtle pt-8 space-y-4">
        <h3 className="text-lg font-heading font-semibold">Privacy &amp; Data Rights (GDPR / DPDP)</h3>

        <div className="bg-surface border border-border-subtle rounded-md p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="font-medium">Export My Personal Data</h4>
            <p className="text-sm text-muted-foreground mt-1">
              Download a portable JSON copy of your profile, project memberships, comments, invitations, and audit activity.
            </p>
          </div>
          <Button variant="outline" onClick={handleExportMyData} disabled={exporting} className="shrink-0">
            <Download className="h-4 w-4 mr-2" />
            {exporting ? 'Exporting...' : 'Export JSON'}
          </Button>
        </div>

        <div className="bg-surface border border-error/30 rounded-md p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h4 className="font-medium text-error">Delete My Account</h4>
            <p className="text-sm text-muted-foreground mt-1">
              Permanently erase your account and personal identifiers. Shared project admins must transfer ownership first.
            </p>
          </div>
          <Button
            variant="destructive"
            onClick={() => setDeleteModalOpen(true)}
            className="shrink-0 bg-accent-rust hover:bg-accent-rust/90 text-white"
          >
            <Trash2 className="h-4 w-4 mr-2" />
            Delete Account
          </Button>
        </div>
      </div>

      <Dialog open={deleteModalOpen} onOpenChange={(open) => { if (!open) { setDeleteModalOpen(false); setDeleteConfirmText(''); } }}>
        <DialogContent className="sm:max-w-md bg-surface border-border-subtle">
          <DialogHeader>
            <DialogTitle className="font-heading text-error flex items-center gap-2">
              <AlertTriangle className="h-5 w-5" /> Permanently Delete Account?
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2 text-sm text-muted-foreground">
            <p>
              This permanently erases your account, profile, project memberships, and personal identifiers.
              Any solo projects you own will also be deleted. This action cannot be undone.
            </p>
            <div className="space-y-2">
              <Label htmlFor="confirm-delete" className="text-foreground">
                Type <span className="font-mono font-bold">DELETE</span> to confirm
              </Label>
              <Input
                id="confirm-delete"
                value={deleteConfirmText}
                onChange={(e) => setDeleteConfirmText(e.target.value)}
                placeholder="DELETE"
                className="bg-surface-sunken border-border-subtle font-mono"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setDeleteModalOpen(false); setDeleteConfirmText(''); }}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteAccount}
              disabled={deleteConfirmText !== 'DELETE' || deletingAccount}
              className="bg-accent-rust hover:bg-accent-rust/90 text-white"
            >
              {deletingAccount ? 'Deleting...' : 'Confirm Permanent Deletion'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
