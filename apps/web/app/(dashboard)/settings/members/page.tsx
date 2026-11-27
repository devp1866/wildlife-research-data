"use client";

import { useEffect, useState } from "react";
import { useProject } from "@/contexts/ProjectContext";
import { api } from "@/lib/api";
import { supabase } from "@/lib/supabase-client";
import { type User } from "@supabase/supabase-js";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Trash, ChevronDown, ChevronUp, Bell, CheckCircle2, XCircle, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { MemberPermissionsPanel } from "@/components/member-permissions-panel";

type Member = {
  id: string;
  project_id: string;
  user_id: string;
  role: string;
  created_at: string;
  user: {
    id: string;
    email: string;
    full_name: string;
    avatar_url: string;
  }
};

type Invite = {
  id: string;
  project_id: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
};

type MyPendingInvite = {
  id: string;
  project_id: string;
  email: string;
  role: string;
  status: string;
  created_at: string;
  projects?: { id: string; name: string };
};

export default function MembersPage() {
  const [user, setUser] = useState<User | null>(null);
  const { activeProject, hasPermission, refreshProjects, refreshPendingInvites } = useProject();

  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [myPendingInvites, setMyPendingInvites] = useState<MyPendingInvite[]>([]);
  const [loadedProjectId, setLoadedProjectId] = useState<string | null>(null);
  const [expandedPermissionsId, setExpandedPermissionsId] = useState<string | null>(null);
  const [actingOnInvite, setActingOnInvite] = useState<Record<string, 'accept' | 'reject'>>({});
  const activeProjectId = activeProject?.id;
  const loading = Boolean(activeProjectId && loadedProjectId !== activeProjectId);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setUser(session?.user || null);
    });
  }, []);

  // Invite form
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("viewer");
  const [isInviting, setIsInviting] = useState(false);

  // My role in this project
  const canInviteMembers = hasPermission('members.invite');
  const canChangeRoles = hasPermission('members.change_role');
  const canRemoveMembers = hasPermission('members.remove');
  const myRole = activeProject?.role || 'viewer';

  // Fine-grained fetchers for targeted reloads from event handlers (no useCallback needed —
  // they are only called from click/submit handlers, never used as effect dependencies)
  const fetchMembers = async () => {
    if (!activeProject) return;
    const res = await api.get(`/projects/${activeProject.id}/members`);
    setMembers(res.data as Member[]);
  };

  const fetchInvites = async () => {
    if (!activeProject) return;
    const res = await api.get(`/projects/${activeProject.id}/invites`);
    setInvites(res.data as Invite[]);
  };

  // Initial full load — setState runs only inside async promise callbacks,
  // while `loading` is derived from `loadedProjectId !== activeProjectId`.
  useEffect(() => {
    if (!activeProjectId) return;
    let cancelled = false;
    Promise.all([
      api.get(`/projects/${activeProjectId}/members`),
      api.get(`/projects/${activeProjectId}/invites`),
      api.get('/invitations/pending'),
    ])
      .then(([membersRes, invitesRes, myInvitesRes]) => {
        if (cancelled) return;
        setMembers(membersRes.data as Member[]);
        setInvites(invitesRes.data as Invite[]);
        setMyPendingInvites(myInvitesRes.data as MyPendingInvite[]);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const error = err as { response?: { data?: { error?: { message?: string } } } };
        toast.error(error.response?.data?.error?.message || "Failed to load members");
      })
      .finally(() => {
        if (!cancelled) setLoadedProjectId(activeProjectId);
      });
    return () => { cancelled = true; };
  }, [activeProjectId]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || !inviteEmail) return;

    try {
      setIsInviting(true);
      await api.post(`/projects/${activeProject.id}/invites`, {
        email: inviteEmail,
        role: inviteRole
      });
      toast.success(`Invite sent to ${inviteEmail}`);
      setInviteEmail("");
      // Only reload the invites list — members didn't change
      fetchInvites();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(error.response?.data?.error?.message || "Failed to send invite");
    } finally {
      setIsInviting(false);
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    if (!activeProject) return;
    try {
      await api.post(`/projects/${activeProject.id}/invites/${inviteId}/revoke`);
      toast.success("Invite revoked");
      // Optimistic removal — no refetch needed
      setInvites(prev => prev.filter(i => i.id !== inviteId));
    } catch {
      toast.error("Failed to revoke invite");
    }
  };

  const handleRemoveMember = async (userId: string) => {
    if (!activeProject) return;
    if (!confirm("Are you sure you want to remove this member?")) return;

    try {
      await api.delete(`/projects/${activeProject.id}/members/${userId}`);
      toast.success("Member removed");
      // Optimistic removal — no refetch needed
      setMembers(prev => prev.filter(m => m.user.id !== userId));
      if (expandedPermissionsId === userId) setExpandedPermissionsId(null);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(error.response?.data?.error?.message || "Failed to remove member");
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    if (!activeProject) return;
    // Optimistic update
    setMembers(prev => prev.map(m => m.user.id === userId ? { ...m, role: newRole } : m));
    try {
      await api.put(`/projects/${activeProject.id}/members/${userId}`, { role: newRole });
      toast.success("Role updated");
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(error.response?.data?.error?.message || "Failed to update role");
      // Revert to server state on failure
      fetchMembers();
    }
  };

  const handleAcceptMyInvite = async (invite: MyPendingInvite) => {
    setActingOnInvite(prev => ({ ...prev, [invite.id]: 'accept' }));
    try {
      await api.post(`/invitations/${invite.id}/accept`);
      toast.success(`Joined "${invite.projects?.name || 'project'}" as ${invite.role.replace('_', ' ')}`);
      // Remove accepted invite optimistically; refresh projects + pending badge
      setMyPendingInvites(prev => prev.filter(i => i.id !== invite.id));
      await Promise.all([refreshProjects(), refreshPendingInvites()]);
    } catch (err: unknown) {
      const e = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(e.response?.data?.error?.message || 'Failed to accept invitation');
      setActingOnInvite(prev => { const n = { ...prev }; delete n[invite.id]; return n; });
    }
  };

  const handleRejectMyInvite = async (invite: MyPendingInvite) => {
    setActingOnInvite(prev => ({ ...prev, [invite.id]: 'reject' }));
    try {
      await api.post(`/invitations/${invite.id}/reject`);
      toast.success('Invitation declined');
      // Remove rejected invite optimistically
      setMyPendingInvites(prev => prev.filter(i => i.id !== invite.id));
      await refreshPendingInvites();
    } catch (err: unknown) {
      const e = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(e.response?.data?.error?.message || 'Failed to decline invitation');
      setActingOnInvite(prev => { const n = { ...prev }; delete n[invite.id]; return n; });
    }
  };

  if (loading) return <div className="p-4 text-muted-foreground text-sm">Loading...</div>;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Members &amp; Invites</h2>
        <p className="text-muted-foreground text-sm mt-1">
          Manage who has access to {activeProject?.name}
        </p>
      </div>

      {/* ── My Pending Invitations (from other projects) ────────────────── */}
      {myPendingInvites.length > 0 && (
        <Card className="border-accent-amber/30 bg-accent-amber/5">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Bell className="h-4 w-4 text-accent-amber" />
              My Pending Invitations
              <span className="ml-auto text-xs font-normal bg-accent-amber/20 text-accent-amber px-2 py-0.5 rounded-full">
                {myPendingInvites.length}
              </span>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {myPendingInvites.map(invite => (
              <div
                key={invite.id}
                className="flex items-center justify-between p-3 rounded-lg border border-border-subtle bg-surface gap-3"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold truncate">
                    {invite.projects?.name || 'Unknown Project'}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Role: <span className="text-accent-forest font-medium capitalize">{invite.role.replace('_', ' ')}</span>
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Button
                    size="sm"
                    onClick={() => handleAcceptMyInvite(invite)}
                    disabled={!!actingOnInvite[invite.id]}
                    className="bg-accent-forest hover:bg-accent-forest/90 text-white h-8 px-3 text-xs"
                  >
                    {actingOnInvite[invite.id] === 'accept'
                      ? <><Loader2 className="h-3 w-3 animate-spin mr-1" />Joining…</>
                      : <><CheckCircle2 className="h-3 w-3 mr-1" />Accept</>
                    }
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleRejectMyInvite(invite)}
                    disabled={!!actingOnInvite[invite.id]}
                    className="border-border-subtle h-8 px-3 text-xs"
                  >
                    {actingOnInvite[invite.id] === 'reject'
                      ? <><Loader2 className="h-3 w-3 animate-spin mr-1" />Declining…</>
                      : <><XCircle className="h-3 w-3 mr-1" />Decline</>
                    }
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* ── Invite New Member ────────────────────────────────────────────── */}
      {canInviteMembers && (
        <div className="bg-surface border border-border-subtle rounded-xl p-6">
          <h2 className="text-sm font-semibold mb-4">Invite New Member</h2>
          <form onSubmit={handleInvite} className="flex gap-4 items-end">
            <div className="flex-1 space-y-2">
              <Label htmlFor="email" className="text-xs">Email Address</Label>
              <Input
                id="email"
                type="email"
                value={inviteEmail}
                onChange={e => setInviteEmail(e.target.value)}
                placeholder="colleague@example.com"
                className="bg-surface-sunken"
                required
              />
            </div>
            <div className="w-48 space-y-2">
              <Label htmlFor="role" className="text-xs">Role</Label>
              <select
                id="role"
                value={inviteRole}
                onChange={e => setInviteRole(e.target.value)}
                className="flex h-10 w-full rounded-md border border-border-subtle bg-surface-sunken px-3 py-2 text-sm ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="viewer">Viewer</option>
                <option value="researcher">Researcher</option>
                <option value="project_lead">Project Lead</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <Button type="submit" disabled={isInviting || !inviteEmail} className="bg-accent-forest hover:bg-accent-forest/90 text-white">
              {isInviting ? "Sending..." : "Send Invite"}
            </Button>
          </form>
        </div>
      )}

      {/* ── Pending Project Invites (sent by admins) ─────────────────────── */}
      {invites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pending Invites</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {invites.map(invite => (
                <div key={invite.id} className="flex items-center justify-between p-3 rounded-lg border border-border bg-surface-sunken">
                  <div className="flex flex-col">
                    <span className="font-medium text-sm">{invite.email}</span>
                    <span className="text-xs text-muted-foreground capitalize">
                      {invite.role.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {new Date(invite.created_at).toLocaleDateString()}
                    </span>
                    {canInviteMembers && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-muted-foreground hover:text-error hover:bg-error/10"
                        onClick={() => handleRevokeInvite(invite.id)}
                        title="Revoke Invite"
                      >
                        <Trash className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Project Members ───────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Project Members
            <span className="ml-2 text-xs font-normal text-muted-foreground">({members.length})</span>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {members.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No members yet.</p>
            )}
            {members.map(member => {
              const isMe = member.user.id === user?.id;
              const canEditThisMember = canChangeRoles &&
                (myRole === 'admin' || (myRole === 'project_lead' && member.role !== 'admin')) &&
                !isMe;

              const canRemoveThisMember = canRemoveMembers &&
                (myRole === 'admin' || (myRole === 'project_lead' && member.role !== 'admin')) &&
                !isMe;

              return (
                <div key={member.id} className="p-4 bg-surface rounded-xl border border-border-subtle">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-accent-amber/20 flex items-center justify-center text-accent-amber font-semibold text-sm">
                        {member.user.full_name?.charAt(0) || member.user.email.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="text-sm font-semibold flex items-center gap-2">
                          {member.user.full_name || member.user.email.split('@')[0]}
                          {isMe && <span className="text-[10px] bg-accent-forest/10 text-accent-forest px-2 py-0.5 rounded-full">You</span>}
                        </div>
                        <div className="text-xs text-muted-foreground">{member.user.email}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={member.role}
                        onChange={(e) => handleRoleChange(member.user.id, e.target.value)}
                        disabled={!canEditThisMember}
                        className="h-8 text-xs border border-border-subtle rounded bg-surface-sunken px-2 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <option value="viewer">Viewer</option>
                        <option value="researcher">Researcher</option>
                        <option value="project_lead">Project Lead</option>
                        {myRole === 'admin' && <option value="admin">Admin</option>}
                      </select>

                      {canRemoveThisMember ? (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-error hover:text-error hover:bg-error/10"
                          onClick={() => handleRemoveMember(member.user.id)}
                          title="Remove member"
                        >
                          <Trash className="h-4 w-4" />
                        </Button>
                      ) : (
                        <div className="w-8" />
                      )}

                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs flex items-center gap-1"
                        onClick={() => setExpandedPermissionsId(expandedPermissionsId === member.user.id ? null : member.user.id)}
                      >
                        {expandedPermissionsId === member.user.id ? (
                          <>Hide Permissions <ChevronUp className="h-3 w-3" /></>
                        ) : (
                          <>Manage Permissions <ChevronDown className="h-3 w-3" /></>
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Permissions Panel — only mounts when expanded */}
                  {expandedPermissionsId === member.user.id && (
                    <MemberPermissionsPanel
                      projectId={activeProject!.id}
                      userId={member.user.id}
                      memberRole={member.role}
                      onUpdate={fetchMembers}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
