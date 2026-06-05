"use client";

import { AlertTriangle, Plus, Trash2, FolderOpen } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { useAuth } from "@/components/features/auth";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { IssueTypeIcon } from "@/components/ui/issue-type-icon";
import { Label } from "@/components/ui/label";
import { ApiClientError, createProjectRequest } from "@/lib/api-client";
import { CreateProjectSchema } from "@/lib/validations/project-schema";
import {
  DEFAULT_ISSUE_TYPES,
} from "@/lib/validations/issue-type-schema";
import { cn } from "@/lib/utils";

import { FolderPickerDialog } from "./folder-picker-dialog";
import { IssueTypeIconPickerDialog } from "./settings/issue-type-icon-picker-dialog";

type IssueTypeEntry = { name: string; color: string; icon: string | null };

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CreateProjectDialog({ open, onOpenChange }: Props) {
  const router = useRouter();
  const { user, inProcessHostMode } = useAuth();
  // VIBE-169: users without a configured host must not be able to pick
  // a repoPath — the folder picker would otherwise leak the web
  // server's filesystem (i.e. another user's host).
  // VIBE-357: except on a self-hosted / in-process deployment, where the
  // web server's filesystem IS the user's machine, so no host is needed.
  const hasHost = Boolean(user?.activeHostId) || inProcessHostMode;
  const [step, setStep] = useState<1 | 2>(1);
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [repoPath, setRepoPath] = useState("");
  const [issueTypes, setIssueTypes] = useState<IssueTypeEntry[]>(
    DEFAULT_ISSUE_TYPES.map((t) => ({ ...t })),
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [iconPickerIndex, setIconPickerIndex] = useState<number | null>(null);

  function reset() {
    setStep(1);
    setName("");
    setKey("");
    setRepoPath("");
    setIssueTypes(DEFAULT_ISSUE_TYPES.map((t) => ({ ...t })));
    setError(null);
    setSubmitting(false);
    setPickerOpen(false);
  }

  function handleOpenChange(next: boolean) {
    if (submitting) return;
    if (!next) reset();
    onOpenChange(next);
  }

  function handleNextStep(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedKey = key.trim();
    const parsed = CreateProjectSchema.safeParse({
      name,
      repoPath,
      ...(trimmedKey.length > 0 ? { key: trimmedKey } : {}),
      issueTypes,
    });
    // Only validate step-1 fields here
    const step1Fields = ["name", "repoPath", "key"];
    const step1Error = parsed.error?.issues.find((i) =>
      i.path.length > 0 && step1Fields.includes(String(i.path[0])),
    );
    if (step1Error) {
      setError(step1Error.message);
      return;
    }
    setStep(2);
  }

  function addIssueType() {
    setIssueTypes((prev) => [
      ...prev,
      { name: "", color: "#6B7280", icon: null },
    ]);
  }

  function updateIssueType(
    index: number,
    patch: Partial<IssueTypeEntry>,
  ) {
    setIssueTypes((prev) =>
      prev.map((t, i) => (i === index ? { ...t, ...patch } : t)),
    );
  }

  function removeIssueType(index: number) {
    setIssueTypes((prev) => prev.filter((_, i) => i !== index));
  }

  const iconPickerEntry =
    iconPickerIndex !== null ? issueTypes[iconPickerIndex] : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const trimmedKey = key.trim();
    const validTypes = issueTypes.filter((t) => t.name.trim().length > 0);
    const parsed = CreateProjectSchema.safeParse({
      name,
      repoPath,
      ...(trimmedKey.length > 0 ? { key: trimmedKey } : {}),
      issueTypes: validTypes.length > 0 ? validTypes : undefined,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSubmitting(true);
    try {
      const project = await createProjectRequest(parsed.data);
      onOpenChange(false);
      reset();
      router.push(`/projects/${project.id}`);
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Something went wrong",
      );
      setSubmitting(false);
    }
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>New project</DialogTitle>
            <DialogDescription>
              {step === 1
                ? "Projects group related issues and Claude Code sessions."
                : "Configure issue types for this project. You can add or remove them later."}
            </DialogDescription>
          </DialogHeader>

          {step === 1 ? (
            <form className="space-y-4" onSubmit={handleNextStep} noValidate>
              <div className="space-y-2">
                <Label htmlFor="project-name">Name</Label>
                <Input
                  id="project-name"
                  autoFocus
                  placeholder="Mobile app rewrite"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={100}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-key">
                  Key{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    (optional)
                  </span>
                </Label>
                <Input
                  id="project-key"
                  placeholder="ABC"
                  value={key}
                  onChange={(e) => setKey(e.target.value.toUpperCase())}
                  maxLength={10}
                  spellCheck={false}
                  autoComplete="off"
                  className="font-mono uppercase"
                />
                <p className="text-xs text-muted-foreground">
                  Short identifier used to prefix issue keys (e.g. ABC-1).
                  Leave blank to auto-generate from the project name.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="project-repo-path">Repository path</Label>
                <div className="flex gap-2">
                  <Input
                    id="project-repo-path"
                    placeholder="/Users/you/code/my-repo"
                    value={repoPath}
                    onChange={(e) => setRepoPath(e.target.value)}
                    required
                    maxLength={1024}
                    spellCheck={false}
                    autoComplete="off"
                    disabled={!hasHost}
                    className="font-mono text-sm"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPickerOpen(true)}
                    disabled={!hasHost}
                  >
                    <FolderOpen className="size-4" />
                    Browse
                  </Button>
                </div>
                {hasHost ? (
                  <p className="text-xs text-muted-foreground">
                    Absolute path to the git repo where session worktrees will
                    be created.
                  </p>
                ) : (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs"
                  >
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                    <p className="text-muted-foreground">
                      You must configure a host first.{" "}
                      <Link
                        href="/hosts"
                        className="font-medium text-foreground underline"
                      >
                        Connect a host
                      </Link>{" "}
                      to pick a repository path.
                    </p>
                  </div>
                )}
              </div>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => handleOpenChange(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={!hasHost}>
                  Next
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <form className="space-y-4" onSubmit={handleSubmit} noValidate>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Issue types</Label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={addIssueType}
                    className="h-7 gap-1 text-xs"
                  >
                    <Plus className="size-3" />
                    Add
                  </Button>
                </div>
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {issueTypes.map((t, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIconPickerIndex(i)}
                        aria-label={`Choose icon for ${t.name || "new type"}`}
                        className={cn(
                          "flex size-8 shrink-0 items-center justify-center rounded-md border border-input bg-background transition-colors",
                          "hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        )}
                      >
                        <IssueTypeIcon
                          icon={t.icon}
                          color={t.color}
                          name={t.name}
                          size={20}
                        />
                      </button>
                      <Input
                        placeholder="Type name"
                        value={t.name}
                        onChange={(e) =>
                          updateIssueType(i, { name: e.target.value })
                        }
                        maxLength={50}
                        className="flex-1"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-8 shrink-0 text-muted-foreground hover:text-destructive"
                        onClick={() => removeIssueType(i)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                  {issueTypes.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      No issue types — you can add them later in project settings.
                    </p>
                  ) : null}
                </div>
              </div>
              {error ? (
                <p className="text-sm text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => { setStep(1); setError(null); }}
                  disabled={submitting}
                >
                  Back
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Creating…" : "Create project"}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <FolderPickerDialog
        open={pickerOpen}
        initialPath={repoPath.trim() || undefined}
        activeHostId={user?.activeHostId ?? null}
        onOpenChange={setPickerOpen}
        onSelect={(path) => setRepoPath(path)}
      />
      {iconPickerEntry ? (
        <IssueTypeIconPickerDialog
          open={iconPickerIndex !== null}
          onOpenChange={(open) => {
            if (!open) setIconPickerIndex(null);
          }}
          initialIcon={iconPickerEntry.icon}
          initialColor={iconPickerEntry.color}
          initialName={iconPickerEntry.name}
          onSubmit={({ icon, color }) => {
            if (iconPickerIndex !== null) {
              updateIssueType(iconPickerIndex, { icon, color });
            }
          }}
        />
      ) : null}
    </>
  );
}
