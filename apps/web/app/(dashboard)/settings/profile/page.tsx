"use client";

import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabase-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function ProfileSettingsPage() {
  const [email, setEmail] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{type: 'success' | 'error', text: string} | null>(null);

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
        data: { full_name: displayName }  // unified key — matches syncUser on API side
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

  if (loading) return <div>Loading...</div>;

  return (
    <div className="max-w-2xl">
      <h2 className="text-xl font-heading font-semibold mb-6">Profile Settings</h2>
      
      {message && (
        <div className={`p-4 rounded-md mb-6 ${message.type === 'success' ? 'bg-success/10 text-success' : 'bg-error/10 text-error'}`}>
          {message.text}
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6 bg-surface border border-border-subtle rounded-xl p-6">
        <div className="space-y-2">
          <Label>Email (Read-only)</Label>
          <Input value={email} disabled className="bg-surface-sunken opacity-60" />
        </div>
        
        <div className="space-y-2">
          <Label>Display Name</Label>
          <Input 
            value={displayName} 
            onChange={(e) => setDisplayName(e.target.value)} 
            placeholder="John Doe"
          />
        </div>

        <Button type="submit" disabled={saving}>
          {saving ? 'Saving...' : 'Save Profile'}
        </Button>
      </form>

      <div className="mt-8 border-t border-border-subtle pt-8">
        <h3 className="text-lg font-heading font-semibold mb-4">Security</h3>
        <div className="bg-surface border border-border-subtle rounded-xl p-6 flex items-center justify-between">
          <div>
            <h4 className="font-medium">Password</h4>
            <p className="text-sm text-muted-foreground mt-1">Send a password reset email to {email}</p>
          </div>
          <Button variant="outline" onClick={handlePasswordReset}>
            Reset Password
          </Button>
        </div>
      </div>
    </div>
  );
}
