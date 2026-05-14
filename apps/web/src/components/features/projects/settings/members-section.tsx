"use client";

import { Trash2, UserPlus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  addProjectMemberRequest,
  ApiClientError,
  listProjectMembersRequest,
  removeProjectMemberRequest,
  updateProjectMemberRoleRequest,
} from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type {
  ProjectMemberDTO,
  ProjectMemberRole,
} from "@/lib/validations/project-member-schema";
import type { ProjectDTO } from "@/lib/validations/project-schema";

import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

const ROLES: ProjectMemberRole[] = ["admin", "editor", "viewer"];

const ROLE_HINTS: Record<ProjectMemberRole, string> = {
  admin: "Manage members, edit project settings, and delete the project.",
  editor: "Create and edit issues, sessions, and comments.",
  viewer: "Read-only access to issues, sessions, and comments.",
};

const selectClass = cn(
  "flex h-8 rounded-md border border-input bg-transparent px-2 text-xs shadow-sm transition-colors",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring",
  "disabled:cursor-not-allowed disabled:opacity-50",
);

export function MembersSection({ project }: Props) {
  const [members, setMembers] = useState<ProjectMemberDTO[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  const [adding, setAdding] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newRole, setNewRole] = useState<ProjectMemberRole>("editor");
  const [submittingNew, setSubmittingNew] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listProjectMembersRequest(project.id)
      .then((list) => {
        if (cancelled) return;
        setLoadError(null);
        setMembers(list);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(
          err instanceof ApiClientError
            ? err.message
            : "Failed to load members",
        );
      });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  async function handleRoleChange(
    member: ProjectMemberDTO,
    role: ProjectMemberRole,
  ) {
    if (role === member.role) return;
    setBusyUserId(member.userId);
    try {
      await updateProjectMemberRoleRequest(project.id, member.userId, role);
      setMembers((prev) =>
        prev
          ? prev.map((m) =>
              m.userId === member.userId ? { ...m, role } : m,
            )
          : prev,
      );
      toast.success(`${member.email} is now ${role}`);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : "Failed to change role",
      );
    } finally {
      setBusyUserId(null);
    }
  }

  async function handleRemove(member: ProjectMemberDTO) {
    const confirmed = window.confirm(
      `Remove ${member.email} from this project? They will lose all access.`,
    );
    if (!confirmed) return;
    setBusyUserId(member.userId);
    try {
      await removeProjectMemberRequest(project.id, member.userId);
      setMembers((prev) =>
        prev ? prev.filter((m) => m.userId !== member.userId) : prev,
      );
      toast.success(`Removed ${member.email}`);
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Failed to remove",
      );
    } finally {
      setBusyUserId(null);
    }
  }

  function startAdd() {
    setAdding(true);
    setNewEmail("");
    setNewRole("editor");
    setAddError(null);
  }
  function cancelAdd() {
    setAdding(false);
    setNewEmail("");
    setAddError(null);
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    setAddError(null);
    const email = newEmail.trim().toLowerCase();
    if (email.length === 0) {
      setAddError("Email is required");
      return;
    }
    setSubmittingNew(true);
    try {
      const created = await addProjectMemberRequest(project.id, {
        email,
        role: newRole,
      });
      setMembers((prev) =>
        prev
          ? [...prev, created].sort((a, b) => a.email.localeCompare(b.email))
          : [created],
      );
      cancelAdd();
      toast.success(`Added ${created.email}`);
    } catch (err) {
      setAddError(
        err instanceof ApiClientError ? err.message : "Failed to add member",
      );
    } finally {
      setSubmittingNew(false);
    }
  }

  return (
    <SectionCard
      id="members"
      title="Members"
      description="Control which users can see and act on this project. Admins manage membership; editors create and edit; viewers are read-only."
    >
      {loadError ? (
        <p className="text-sm text-destructive" role="alert">
          {loadError}
        </p>
      ) : members === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <div className="space-y-3">
          {members.length === 0 ? (
            <p className="text-sm text-muted-foreground">No members yet.</p>
          ) : (
            <ul className="space-y-2">
              {members.map((m) => (
                <li
                  key={m.userId}
                  className="flex flex-wrap items-center gap-2 rounded-md border bg-background px-3 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">
                      {m.name}
                    </div>
                    <div className="truncate text-xs text-muted-foreground">
                      {m.email}
                    </div>
                  </div>
                  <select
                    aria-label={`Role for ${m.email}`}
                    value={m.role}
                    onChange={(e) =>
                      handleRoleChange(m, e.target.value as ProjectMemberRole)
                    }
                    disabled={busyUserId === m.userId}
                    className={cn(selectClass, "w-28")}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${m.email}`}
                    onClick={() => handleRemove(m)}
                    disabled={busyUserId === m.userId}
                    className="size-8 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {adding ? (
            <form
              onSubmit={handleAdd}
              className="space-y-2 rounded-md border border-dashed bg-muted/30 px-3 py-3"
              noValidate
            >
              <Label className="text-xs font-medium">Add member</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="email"
                  autoFocus
                  placeholder="user@example.com"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  disabled={submittingNew}
                  className="min-w-0 flex-1"
                />
                <select
                  aria-label="Role for new member"
                  value={newRole}
                  onChange={(e) => setNewRole(e.target.value as ProjectMemberRole)}
                  disabled={submittingNew}
                  className={cn(selectClass, "h-9 w-28")}
                >
                  {ROLES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <Button
                  type="submit"
                  size="sm"
                  disabled={submittingNew || newEmail.trim().length === 0}
                >
                  {submittingNew ? "Adding…" : "Add"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={cancelAdd}
                  disabled={submittingNew}
                >
                  Cancel
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {ROLE_HINTS[newRole]}
              </p>
              {addError ? (
                <p className="text-sm text-destructive" role="alert">
                  {addError}
                </p>
              ) : null}
            </form>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={startAdd}
              className="gap-1"
            >
              <UserPlus className="size-4" />
              Add member
            </Button>
          )}
        </div>
      )}
    </SectionCard>
  );
}
