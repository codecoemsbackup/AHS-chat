import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Crown,
  Hash,
  Headphones,
  Megaphone,
  Pencil,
  Plus,
  Shield,
  ShieldCheck,
  ScrollText,
  Tags,
  KeyRound,
  Trash2,
  UserRound,
  UserRoundX,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import CodeCoemsCrown from "@/components/CodeCoemsCrown";
import type { Channel, CustomRole, PublishedRule, SiteAnnouncement, User } from "@shared/schema";

export type ServerMember = User & {
  isBanned: boolean;
  banReason: string | null;
  roles: CustomRole[];
};

interface ServerSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  channels: Channel[];
  members: ServerMember[];
  actor: User;
}

export default function ServerSettingsDialog({
  open,
  onOpenChange,
  channels,
  members,
  actor,
}: ServerSettingsDialogProps) {
  const [tab, setTab] = useState<"channels" | "members" | "announcement" | "rules" | "roles">("channels");
  const [channelName, setChannelName] = useState("");
  const [channelDescription, setChannelDescription] = useState("");
  const [channelType, setChannelType] = useState<"text" | "voice">("text");
  const [editingChannel, setEditingChannel] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingDescription, setEditingDescription] = useState("");
  const [editingMember, setEditingMember] = useState<string | null>(null);
  const [memberName, setMemberName] = useState("");
  const [passwordResetMember, setPasswordResetMember] = useState<ServerMember | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [passwordResetting, setPasswordResetting] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const canManageAdmins = actor.isOwner;
  const canAssignOwners =
    actor.isOwner && actor.username?.toLowerCase() === "codecoems";

  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["/api/server"] });

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      await refresh();
      toast({ title: "Updated", description: success });
    } catch (error: any) {
      toast({
        title: "Couldn't update",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  };

  const createChannel = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!channelName.trim()) return;
    await run(
      () =>
        apiRequest("/api/channels", "POST", {
          name: channelName.trim(),
          description: channelDescription.trim() || undefined,
          type: channelType,
        }),
      `${channelType === "voice" ? "Voice channel" : `#${channelName.trim()}`} is ready.`,
    );
    setChannelName("");
    setChannelDescription("");
    setChannelType("text");
  };

  const saveChannel = async (channelId: string) => {
    await run(
      () =>
        apiRequest(`/api/channels/${channelId}`, "PATCH", {
          name: editingName.trim(),
          description: editingDescription.trim() || undefined,
        }),
      "Channel details saved.",
    );
    setEditingChannel(null);
  };

  const deleteChannel = (channel: Channel) => {
    if (channel.name.toLowerCase() === "general") {
      toast({
        title: "General stays",
        description: "The default general channel cannot be deleted.",
      });
      return;
    }
    if (!window.confirm(`Delete #${channel.name}? Its messages will be removed.`)) return;
    void run(
      () => apiRequest(`/api/channels/${channel.id}`, "DELETE"),
      `#${channel.name} was deleted.`,
    );
  };

  const saveMemberName = async (userId: string) => {
    await run(
      () => apiRequest(`/api/server/members/${userId}/name`, "PATCH", { username: memberName }),
      "Member name changed.",
    );
    setEditingMember(null);
  };

  const toggleAdmin = (member: ServerMember) => {
    void run(
      () =>
        apiRequest(`/api/server/members/${member.id}/admin`, "PATCH", {
          isAdmin: !member.isAdmin,
        }),
      `${member.username || "Member"} is ${member.isAdmin ? "no longer" : "now"} an admin.`,
    );
  };

  const toggleOwner = (member: ServerMember) => {
    void run(
      () =>
        apiRequest(`/api/server/members/${member.id}/owner`, "PATCH", {
          isOwner: !member.isOwner,
        }),
      `${member.username || "Member"} is ${member.isOwner ? "no longer" : "now"} an owner.`,
    );
  };

  const resetMemberPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!passwordResetMember || passwordResetting) return;
    if (newPassword !== confirmNewPassword) {
      toast({
        title: "Passwords don't match",
        description: "Enter the same new password in both fields.",
        variant: "destructive",
      });
      return;
    }

    setPasswordResetting(true);
    try {
      await apiRequest(
        `/api/server/members/${passwordResetMember.id}/password`,
        "PUT",
        { password: newPassword },
      );
      toast({
        title: "Password reset",
        description: `${passwordResetMember.username || "Member"}'s password was changed and their active sessions were signed out.`,
      });
      setPasswordResetMember(null);
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (error) {
      toast({
        title: "Couldn't reset password",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setPasswordResetting(false);
    }
  };

  const toggleBan = (member: ServerMember) => {
    if (member.isBanned) {
      void run(
        () => apiRequest(`/api/server/members/${member.id}/ban`, "DELETE"),
        `${member.username || "Member"} can access the server again.`,
      );
      return;
    }
    const reason = window.prompt("Optional ban reason:", "") ?? "";
    void run(
      () =>
        apiRequest(`/api/server/members/${member.id}/ban`, "POST", {
          reason: reason.trim() || undefined,
        }),
      `${member.username || "Member"} was banned.`,
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Server settings
          </DialogTitle>
          <DialogDescription>
            Manage channels, members, and the permissions that keep this community safe.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2 border-b border-border">
          <Button
            variant={tab === "channels" ? "secondary" : "ghost"}
            onClick={() => setTab("channels")}
            className="rounded-b-none"
          >
            <Hash className="mr-2 h-4 w-4" /> Channels
          </Button>
          <Button
            variant={tab === "members" ? "secondary" : "ghost"}
            onClick={() => setTab("members")}
            className="rounded-b-none"
          >
            <UserRound className="mr-2 h-4 w-4" /> Members
          </Button>
          {canAssignOwners && (
            <Button
              variant={tab === "announcement" ? "secondary" : "ghost"}
              onClick={() => setTab("announcement")}
              className="rounded-b-none"
            >
              <Megaphone className="mr-2 h-4 w-4" /> Announcement
            </Button>
          )}
          {actor.isOwner && (
            <Button
              variant={tab === "rules" ? "secondary" : "ghost"}
              onClick={() => setTab("rules")}
              className="rounded-b-none"
            >
              <ScrollText className="mr-2 h-4 w-4" /> Rules
            </Button>
          )}
          {actor.isOwner && (
            <Button
              variant={tab === "roles" ? "secondary" : "ghost"}
              onClick={() => setTab("roles")}
              className="rounded-b-none"
            >
              <Tags className="mr-2 h-4 w-4" /> Roles
            </Button>
          )}
        </div>

        <ScrollArea className="max-h-[55vh] pr-4">
          {tab === "channels" ? (
            <div className="space-y-5">
              <form onSubmit={createChannel} className="rounded-lg border border-border bg-muted/30 p-4 space-y-3">
                <div>
                  <h3 className="font-semibold">Create a channel</h3>
                  <p className="text-sm text-muted-foreground">
                    Give your community another focused place to talk.
                  </p>
                </div>
                <div className="grid gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
                  <div className="space-y-1">
                    <Label htmlFor="new-channel-name">Name</Label>
                    <Input
                      id="new-channel-name"
                      placeholder="announcements"
                      value={channelName}
                      onChange={(event) => setChannelName(event.target.value)}
                      maxLength={40}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="new-channel-type">Type</Label>
                    <select
                      id="new-channel-type"
                      value={channelType}
                      onChange={(event) => setChannelType(event.target.value as "text" | "voice")}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
                    >
                      <option value="text">Text</option>
                      <option value="voice">Voice</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="new-channel-description">Description</Label>
                    <Input
                      id="new-channel-description"
                      placeholder="What belongs here?"
                      value={channelDescription}
                      onChange={(event) => setChannelDescription(event.target.value)}
                      maxLength={120}
                    />
                  </div>
                  <Button type="submit" className="self-end" disabled={!channelName.trim()}>
                    <Plus className="mr-2 h-4 w-4" /> Add
                  </Button>
                </div>
              </form>

              <div className="space-y-2">
                {channels.map((channel) => (
                  <div key={channel.id} className="rounded-lg border border-border p-3">
                    {editingChannel === channel.id ? (
                      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto_auto] items-end">
                        <div className="space-y-1">
                          <Label htmlFor={`edit-channel-${channel.id}`}>Name</Label>
                          <Input
                            id={`edit-channel-${channel.id}`}
                            value={editingName}
                            onChange={(event) => setEditingName(event.target.value)}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`edit-description-${channel.id}`}>Description</Label>
                          <Input
                            id={`edit-description-${channel.id}`}
                            value={editingDescription}
                            onChange={(event) => setEditingDescription(event.target.value)}
                          />
                        </div>
                        <Button onClick={() => void saveChannel(channel.id)}>Save</Button>
                        <Button variant="ghost" size="icon" onClick={() => setEditingChannel(null)}>
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-3">
                        {channel.type === "voice"
                          ? <Headphones className="h-4 w-4 text-muted-foreground" />
                          : <Hash className="h-4 w-4 text-muted-foreground" />}
                        <div className="min-w-0 flex-1">
                          <p className="font-medium">
                            {channel.type === "voice" ? channel.name : `#${channel.name}`}
                          </p>
                          {channel.description && (
                            <p className="text-sm text-muted-foreground truncate">{channel.description}</p>
                          )}
                        </div>
                        {channel.name.toLowerCase() === "general" && <Badge variant="outline">Default</Badge>}
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Edit ${channel.name}`}
                          onClick={() => {
                            setEditingChannel(channel.id);
                            setEditingName(channel.name);
                            setEditingDescription(channel.description || "");
                          }}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`Delete ${channel.name}`}
                          onClick={() => deleteChannel(channel)}
                          disabled={channel.name.toLowerCase() === "general"}
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ) : tab === "members" ? (
            <div className="space-y-4">
              <div className="space-y-2">
                {members.map((member) => (
                  <div key={member.id} className="rounded-lg border border-border p-3">
                    <div className="flex items-center gap-3">
                      <div className="h-9 w-9 shrink-0 rounded-full bg-primary/10 flex items-center justify-center">
                        <UserRound className="h-4 w-4 text-primary" />
                      </div>
                      <div className="min-w-0 flex-1">
                        {editingMember === member.id ? (
                          <div className="flex gap-2">
                            <Input
                              value={memberName}
                              onChange={(event) => setMemberName(event.target.value)}
                              className="h-8 max-w-48"
                              autoFocus
                            />
                            <Button size="sm" onClick={() => void saveMemberName(member.id)}>Save</Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditingMember(null)}>Cancel</Button>
                          </div>
                        ) : (
                          <p className="flex items-center gap-1 font-medium truncate">
                            <span className="truncate">{member.displayName || member.username || member.firstName || "Unnamed member"}</span>
                            <CodeCoemsCrown username={member.username} />
                          </p>
                        )}
                        <div className="flex items-center gap-2 mt-1">
                          {member.isOwner && <Badge variant="outline">Owner</Badge>}
                          {!member.isOwner && member.isAdmin && <Badge variant="secondary">Admin</Badge>}
                          {member.roles.map((role) => (
                            <Badge
                              key={role.id}
                              variant="outline"
                              style={{ borderColor: role.color, color: role.color }}
                            >
                              {role.name}
                            </Badge>
                          ))}
                          {member.isBanned && <Badge variant="destructive">Banned</Badge>}
                        </div>
                      </div>
                      {canAssignOwners && member.username?.toLowerCase() !== "codecoems" && (
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label={`${member.isOwner ? "Remove owner from" : "Make"} ${member.username || "member"}`}
                          onClick={() => toggleOwner(member)}
                        >
                          <Crown className={`h-4 w-4 ${member.isOwner ? "text-amber-500" : "text-muted-foreground"}`} />
                        </Button>
                      )}
                      {!member.isOwner && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Change ${member.username || "member"} name`}
                            onClick={() => {
                              setEditingMember(member.id);
                              setMemberName(member.username || "");
                            }}
                          >
                            <Pencil className="h-4 w-4" />
                          </Button>
                          {canManageAdmins && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`${member.isAdmin ? "Remove admin from" : "Make"} ${member.username || "member"}`}
                              onClick={() => toggleAdmin(member)}
                            >
                              <Shield className={`h-4 w-4 ${member.isAdmin ? "text-primary" : "text-muted-foreground"}`} />
                            </Button>
                          )}
                          {canManageAdmins && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={`Reset password for ${member.username || "member"}`}
                              title="Forgot password? Reset it"
                              onClick={() => {
                                setPasswordResetMember(member);
                                setNewPassword("");
                                setConfirmNewPassword("");
                              }}
                            >
                              <KeyRound className="h-4 w-4 text-muted-foreground" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`${member.isBanned ? "Unban" : "Ban"} ${member.username || "member"}`}
                            onClick={() => toggleBan(member)}
                          >
                            <UserRoundX className={`h-4 w-4 ${member.isBanned ? "text-primary" : "text-destructive"}`} />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : tab === "announcement" && canAssignOwners ? (
            <SiteAnnouncementSettings />
          ) : tab === "rules" && actor.isOwner ? (
            <RulesSettings />
          ) : tab === "roles" && actor.isOwner ? (
            <RolesSettings members={members} />
          ) : null}
        </ScrollArea>
      </DialogContent>
      <Dialog
        open={passwordResetMember !== null}
        onOpenChange={(open) => {
          if (!open && !passwordResetting) {
            setPasswordResetMember(null);
            setNewPassword("");
            setConfirmNewPassword("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset member password</DialogTitle>
            <DialogDescription>
              Set a new password for {passwordResetMember?.username || "this member"}. They will need to sign in again on their devices.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(event) => void resetMemberPassword(event)}>
            <div className="space-y-2">
              <Label htmlFor="member-new-password">New password</Label>
              <Input
                id="member-new-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="member-confirm-password">Confirm new password</Label>
              <Input
                id="member-confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                maxLength={128}
                required
                value={confirmNewPassword}
                onChange={(event) => setConfirmNewPassword(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={passwordResetting}
                onClick={() => {
                  setPasswordResetMember(null);
                  setNewPassword("");
                  setConfirmNewPassword("");
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  passwordResetting ||
                  newPassword.length < 8 ||
                  newPassword.length > 128 ||
                  confirmNewPassword.length < 8 ||
                  confirmNewPassword.length > 128
                }
              >
                {passwordResetting ? "Resetting..." : "Set new password"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Dialog>
  );
}

function RolesSettings({ members }: { members: ServerMember[] }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [color, setColor] = useState("#7c3aed");
  const [selectedMembers, setSelectedMembers] = useState<Record<string, string>>({});
  const rolesQuery = useQuery<CustomRole[]>({
    queryKey: ["/api/server/roles"],
  });
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["/api/server/roles"] }),
      queryClient.invalidateQueries({ queryKey: ["/api/server"] }),
    ]);
  };
  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      await refresh();
      toast({ title: "Updated", description: success });
      return true;
    } catch (error) {
      toast({
        title: "Couldn't update roles",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
      return false;
    }
  };
  const createRole = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) return;
    const created = await run(
      () => apiRequest("/api/server/roles", "POST", { name: name.trim(), color }),
      `${name.trim()} role created.`,
    );
    if (created) setName("");
  };
  const updateMemberRoles = (member: ServerMember, roleId: string, add: boolean) => {
    const roleIds = new Set(member.roles.map((role) => role.id));
    if (add) roleIds.add(roleId);
    else roleIds.delete(roleId);
    void run(
      () => apiRequest(`/api/server/members/${member.id}/roles`, "PUT", {
        roleIds: Array.from(roleIds),
      }),
      `${member.username || "Member"}'s roles updated.`,
    );
  };

  return (
    <div className="space-y-5 py-2">
      <form onSubmit={createRole} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
        <div>
          <h3 className="font-semibold">Create a role</h3>
          <p className="text-sm text-muted-foreground">
            Roles are display labels only and do not grant permissions.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Role name"
            maxLength={32}
            required
          />
          <Input
            type="color"
            value={color}
            onChange={(event) => setColor(event.target.value)}
            aria-label="Role color"
            className="h-10 w-14 p-1"
          />
          <Button type="submit" disabled={!name.trim()}>Create role</Button>
        </div>
      </form>

      {rolesQuery.isLoading ? (
        <p className="text-sm text-muted-foreground">Loading roles...</p>
      ) : rolesQuery.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {rolesQuery.error instanceof Error ? rolesQuery.error.message : "Couldn't load roles."}
        </p>
      ) : rolesQuery.data?.length ? (
        rolesQuery.data.map((role) => {
          const assignedMembers = members.filter((member) =>
            member.roles.some((memberRole) => memberRole.id === role.id),
          );
          const selectedMemberId = selectedMembers[role.id] || "";
          return (
            <article key={role.id} className="space-y-3 rounded-lg border border-border p-4">
              <div className="flex items-center justify-between gap-3">
                <Badge
                  variant="outline"
                  style={{ borderColor: role.color, color: role.color }}
                >
                  {role.name}
                </Badge>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete ${role.name} role`}
                  onClick={() => {
                    if (window.confirm(`Delete the ${role.name} role and remove it from members?`)) {
                      void run(
                        () => apiRequest(`/api/server/roles/${role.id}`, "DELETE"),
                        `${role.name} role deleted.`,
                      );
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedMemberId}
                  onChange={(event) => setSelectedMembers((current) => ({
                    ...current,
                    [role.id]: event.target.value,
                  }))}
                  className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-3 text-sm"
                  aria-label={`Select member for ${role.name} role`}
                >
                  <option value="">Choose a member to assign</option>
                  {members
                    .filter((member) => !member.roles.some((item) => item.id === role.id))
                    .map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.displayName || member.username || member.firstName || "Unnamed member"}
                      </option>
                    ))}
                </select>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={!selectedMemberId}
                  onClick={() => {
                    const member = members.find((item) => item.id === selectedMemberId);
                    if (member) updateMemberRoles(member, role.id, true);
                    setSelectedMembers((current) => ({ ...current, [role.id]: "" }));
                  }}
                >
                  Assign
                </Button>
              </div>
              <div className="flex flex-wrap gap-2">
                {assignedMembers.length ? assignedMembers.map((member) => (
                  <Badge key={member.id} variant="secondary" className="gap-1">
                    {member.displayName || member.username || member.firstName || "Unnamed member"}
                    <button
                      type="button"
                      onClick={() => updateMemberRoles(member, role.id, false)}
                      aria-label={`Remove ${role.name} from ${member.username || "member"}`}
                      className="ml-1 rounded-full hover:text-destructive"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </Badge>
                )) : (
                  <p className="text-xs text-muted-foreground">No members assigned yet.</p>
                )}
              </div>
            </article>
          );
        })
      ) : (
        <p className="text-sm text-muted-foreground">No custom roles yet.</p>
      )}
    </div>
  );
}

function RulesSettings() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [newRule, setNewRule] = useState("");
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState("");
  const [saving, setSaving] = useState(false);
  const { data: rules = [], isLoading, isError, refetch } = useQuery<PublishedRule[]>({
    queryKey: ["/api/rules"],
  });

  const saveRule = async (action: () => Promise<unknown>, message: string) => {
    if (saving) return false;
    setSaving(true);
    try {
      await action();
      await queryClient.invalidateQueries({ queryKey: ["/api/rules"] });
      toast({ title: "Rules updated", description: message });
      return true;
    } catch (error: unknown) {
      toast({
        title: "Couldn't update rules",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const addRule = (event: React.FormEvent) => {
    event.preventDefault();
    const content = newRule.trim();
    if (!content) return;
    void saveRule(
      () => apiRequest("/api/rules", "POST", { content }),
      "The rule is now published.",
    ).then((saved) => {
      if (saved) setNewRule("");
    });
  };

  const updateRule = (ruleId: string) => {
    const content = editingContent.trim();
    if (!content) return;
    void saveRule(
      () => apiRequest(`/api/rules/${ruleId}`, "PATCH", { content }),
      "The rule was saved.",
    ).then((saved) => {
      if (saved) setEditingRuleId(null);
    });
  };

  const deleteRule = (rule: PublishedRule) => {
    if (!window.confirm("Remove this published rule?")) return;
    void saveRule(
      () => apiRequest(`/api/rules/${rule.id}`, "DELETE"),
      "The rule was removed.",
    );
  };

  const unapproveRule = (rule: PublishedRule) => {
    if (!rule.sourceSuggestionId) return;
    if (!window.confirm("Unapprove this suggested rule and remove it from #rules?")) return;
    void saveRule(
      () => apiRequest(
        `/api/rule-suggestions/${rule.sourceSuggestionId}/unapprove`,
        "POST",
        {},
      ),
      "The suggestion was unapproved and removed from #rules.",
    );
  };

  return (
    <div className="space-y-5">
      <form onSubmit={addRule} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
        <div>
          <h3 className="font-semibold">Add a rule</h3>
          <p className="text-sm text-muted-foreground">
            Rules added here appear in the read-only #rules channel.
          </p>
        </div>
        <Textarea
          value={newRule}
          onChange={(event) => setNewRule(event.target.value)}
          placeholder="Write a rule..."
          maxLength={2000}
          rows={3}
        />
        <Button type="submit" disabled={saving || !newRule.trim()}>
          <Plus className="mr-2 h-4 w-4" /> Add rule
        </Button>
      </form>

      <section className="space-y-3">
        <h3 className="font-semibold">Published rules</h3>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading rules...</p>
        ) : isError ? (
          <div className="flex items-center justify-between gap-3 text-sm text-destructive">
            <span>Couldn’t load the rules.</span>
            <Button type="button" variant="ghost" size="sm" onClick={() => void refetch()}>Retry</Button>
          </div>
        ) : rules.length === 0 ? (
          <p className="text-sm text-muted-foreground">No rules have been published yet.</p>
        ) : rules.map((rule, index) => (
          <article key={rule.id} className="space-y-3 rounded-lg border border-black bg-zinc-800 p-3 text-zinc-100">
            {editingRuleId === rule.id ? (
              <>
                <Textarea
                  value={editingContent}
                  onChange={(event) => setEditingContent(event.target.value)}
                  maxLength={2000}
                  rows={3}
                />
                <div className="flex gap-2">
                  <Button type="button" size="sm" disabled={saving || !editingContent.trim()} onClick={() => updateRule(rule.id)}>
                    Save
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditingRuleId(null)}>
                    Cancel
                  </Button>
                </div>
              </>
            ) : (
              <div className="flex items-start gap-3">
                <span className="pt-1 text-sm font-semibold text-zinc-400">{index + 1}.</span>
                <p className="min-w-0 flex-1 whitespace-pre-wrap break-words text-sm">{rule.content}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Edit rule ${index + 1}`}
                  onClick={() => {
                    setEditingRuleId(rule.id);
                    setEditingContent(rule.content);
                  }}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Delete rule ${index + 1}`}
                  disabled={saving}
                  onClick={() => deleteRule(rule)}
                >
                  <Trash2 className="h-4 w-4 text-destructive" />
                </Button>
                {rule.sourceSuggestionId && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={saving}
                    onClick={() => unapproveRule(rule)}
                  >
                    Unapprove
                  </Button>
                )}
              </div>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}

function SiteAnnouncementSettings() {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: announcement, isLoading } = useQuery<SiteAnnouncement | null>({
    queryKey: ["/api/site-announcement"],
  });

  const publish = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim() || saving) return;
    setSaving(true);
    try {
      await apiRequest("/api/site-announcement", "POST", { message: draft.trim() });
      setDraft("");
      await queryClient.invalidateQueries({ queryKey: ["/api/site-announcement"] });
      toast({ title: "Announcement published", description: "It is now visible across the site." });
    } catch (error: any) {
      toast({
        title: "Couldn't publish announcement",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const clear = async () => {
    if (clearing) return;
    setClearing(true);
    try {
      await apiRequest("/api/site-announcement", "DELETE");
      await queryClient.invalidateQueries({ queryKey: ["/api/site-announcement"] });
      toast({ title: "Announcement cleared" });
    } catch (error: any) {
      toast({
        title: "Couldn't clear announcement",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="space-y-5">
      <form onSubmit={publish} className="space-y-3 rounded-lg border border-border bg-muted/30 p-4">
        <div>
          <h3 className="font-semibold">Publish a site announcement</h3>
          <p className="text-sm text-muted-foreground">
            Visitors will see a banner and a popup once for each new announcement.
          </p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="site-announcement-message">Message</Label>
          <Textarea
            id="site-announcement-message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Write an announcement for everyone..."
            maxLength={500}
            rows={4}
          />
          <p className="text-right text-xs text-muted-foreground">{draft.length}/500</p>
        </div>
        <Button type="submit" disabled={!draft.trim() || saving}>
          <Megaphone className="mr-2 h-4 w-4" />
          {saving ? "Publishing..." : "Publish"}
        </Button>
      </form>

      <section className="space-y-2 rounded-lg border border-border p-4">
        <h3 className="font-semibold">Active announcement</h3>
        {isLoading ? (
          <p className="text-sm text-muted-foreground">Loading announcement...</p>
        ) : announcement ? (
          <>
            <p className="whitespace-pre-wrap break-words text-sm">{announcement.message}</p>
            <Button variant="outline" onClick={() => void clear()} disabled={clearing}>
              <Trash2 className="mr-2 h-4 w-4" />
              {clearing ? "Clearing..." : "Clear announcement"}
            </Button>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">There is no active announcement.</p>
        )}
      </section>
    </div>
  );
}
