"use client";

import { useEffect, useState, useCallback } from "react";
import { useProject } from "@/contexts/ProjectContext";
import { api } from "@/lib/api";
import { supabase } from "@/lib/supabase-client";
import { type User } from "@supabase/supabase-js";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Trash, ChevronDown, ChevronUp } from "lucide-react";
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

export default function MembersPage() {
  const [user, setUser] = useState<User | null>(null);
  const { activeProject, hasPermission } = useProject();
  
  const [members, setMembers] = useState<Member[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedPermissionsId, setExpandedPermissionsId] = useState<string | null>(null);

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
  const myRole = activeProject?.role || 'viewer';
  const canInviteMembers = hasPermission('members.invite');
  const canChangeRoles = hasPermission('members.change_role');
  const canRemoveMembers = hasPermission('members.remove');

  const fetchData = useCallback(async () => {
    if (!activeProject) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [membersRes, invitesRes] = await Promise.all([
        api.get(`/projects/${activeProject.id}/members`),
        api.get(`/projects/${activeProject.id}/invites`)
      ]);
      setMembers(membersRes.data as Member[]);
      setInvites(invitesRes.data as Invite[]);
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(error.response?.data?.error?.message || "Failed to load members");
    } finally {
      setLoading(false);
    }
  }, [activeProject]);

  useEffect(() => {
    // eslint-disable-next-line
    fetchData();
  }, [fetchData]);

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
      fetchData();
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
      fetchData();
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
      fetchData();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(error.response?.data?.error?.message || "Failed to remove member");
    }
  };

  const handleRoleChange = async (userId: string, newRole: string) => {
    if (!activeProject) return;
    try {
      await api.put(`/projects/${activeProject.id}/members/${userId}`, { role: newRole });
      toast.success("Role updated");
      fetchData();
    } catch (err: unknown) {
      const error = err as { response?: { data?: { error?: { message?: string } } } };
      toast.error(error.response?.data?.error?.message || "Failed to update role");
      fetchData(); // Reset the select
    }
  };

  if (loading) return <div className="p-4">Loading...</div>;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h2 className="text-xl font-bold tracking-tight">Members & Invites</h2>
        <p className="text-muted-foreground">
          Manage who has access to {activeProject?.name}
        </p>
      </div>

      {/* Invites Section */}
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
                className="flex h-10 w-full rounded-md border border-border-subtle bg-surface-sunken px-3 py-2 text-sm ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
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

      {invites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Pending Invites</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {invites.map(invite => (
                <div key={invite.id} className="flex items-center justify-between p-3 rounded-lg border border-border bg-surface-sunken">
                  <div className="flex flex-col">
                    <span className="font-medium text-sm">{invite.email}</span>
                    <span className="text-xs text-muted-foreground">Invited as {invite.role}</span>
                  </div>
                  <div className="h-8 text-xs border border-border-subtle rounded bg-surface-sunken flex items-center px-2 text-muted-foreground capitalize">
                    {invite.role.replace('_', ' ')}
                  </div>
                        
                  {canInviteMembers ? (
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="h-8 w-8 text-muted-foreground hover:text-foreground"
                      onClick={() => handleRevokeInvite(invite.id)}
                      title="Revoke Invite"
                    >
                      <Trash className="h-4 w-4" />
                    </Button>
                  ) : (
                    <div className="w-8" />
                  )}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">Project Members</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {members.map(member => {
              const canEditThisMember = canChangeRoles && 
                (myRole === 'admin' || (myRole === 'project_lead' && member.role !== 'admin')) &&
                member.user.id !== user?.id;
                
              const canRemoveThisMember = canRemoveMembers && 
                (myRole === 'admin' || (myRole === 'project_lead' && member.role !== 'admin')) &&
                member.user.id !== user?.id;

              return (
                <div key={member.id} className="p-4 bg-surface rounded-xl border border-border-subtle">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-full bg-accent-amber/20 flex items-center justify-center text-accent-amber font-semibold">
                        {member.user.full_name?.charAt(0) || member.user.email.charAt(0).toUpperCase()}
                      </div>
                      <div>
                        <div className="text-sm font-semibold flex items-center gap-2">
                          {member.user.full_name || 'No Name'}
                          {member.user.id === user?.id && <span className="text-[10px] bg-accent-forest/10 text-accent-forest px-2 py-0.5 rounded-full">You</span>}
                        </div>
                        <div className="text-xs text-muted-foreground">{member.user.email}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <select
                        value={member.role}
                        onChange={(e) => handleRoleChange(member.user.id, e.target.value)}
                        disabled={!canEditThisMember}
                        className="h-8 text-xs border border-border-subtle rounded bg-surface-sunken focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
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
                        >
                          <Trash className="h-4 w-4" />
                        </Button>
                      ) : (
                        <div className="w-8" />
                      )}

                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs ml-2 flex items-center gap-1"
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
                  
                  {/* Permissions Panel */}
                  {expandedPermissionsId === member.user.id && (
                    <MemberPermissionsPanel 
                      projectId={activeProject!.id} 
                      userId={member.user.id} 
                      memberRole={member.role}
                      onUpdate={() => fetchData()}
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
