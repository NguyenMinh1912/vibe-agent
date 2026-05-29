"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ApiClientError,
  listProjectBranchesRequest,
  updateProjectRequest,
} from "@/lib/api-client";
import {
  UpdateProjectSchema,
  type ProjectDTO,
} from "@/lib/validations/project-schema";

import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

const BRANCH_LIST_ID = "project-worktree-base-branch-options";

export function WorktreesSection({ project }: Props) {
  const router = useRouter();
  const initial = project.worktreeBaseBranch ?? "";
  const [baseBranch, setBaseBranch] = useState(initial);
  const [branches, setBranches] = useState<string[]>([]);
  const [currentBranch, setCurrentBranch] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trimmed = baseBranch.trim();
  const dirty = trimmed !== initial;

  // Best-effort: load the repo's branches for the suggestion list. A
  // disconnected host or a bad repo path just leaves the picker empty —
  // the field still works as free text.
  useEffect(() => {
    let cancelled = false;
    listProjectBranchesRequest(project.id)
      .then((res) => {
        if (cancelled) return;
        setBranches(res.branches);
        setCurrentBranch(res.currentBranch);
      })
      .catch(() => {
        // Ignore — suggestions are optional.
      });
    return () => {
      cancelled = true;
    };
  }, [project.id]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || saving) return;
    setError(null);
    setSavedAt(null);

    const patch = {
      worktreeBaseBranch: trimmed.length > 0 ? trimmed : null,
    };
    const parsed = UpdateProjectSchema.safeParse(patch);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateProjectRequest(project.id, parsed.data);
      setBaseBranch(updated.worktreeBaseBranch ?? "");
      setSavedAt(new Date().toISOString());
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setBaseBranch(initial);
    setError(null);
    setSavedAt(null);
  }

  return (
    <SectionCard
      id="worktrees"
      title="Worktrees"
      description="Which branch new issue worktrees are created from."
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="project-worktree-base-branch">Base branch</Label>
          <Input
            id="project-worktree-base-branch"
            list={BRANCH_LIST_ID}
            value={baseBranch}
            onChange={(e) => setBaseBranch(e.target.value)}
            maxLength={255}
            spellCheck={false}
            autoComplete="off"
            placeholder={currentBranch ?? "main"}
            disabled={saving}
            className="font-mono text-sm"
          />
          <datalist id={BRANCH_LIST_ID}>
            {branches.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
          <p className="text-xs text-muted-foreground">
            New issue worktrees branch from this base (the freshly-fetched{" "}
            <code>origin/&lt;branch&gt;</code> when available). Leave empty to
            branch from the repository&apos;s current checked-out branch
            {currentBranch ? (
              <>
                {" "}
                (<code>{currentBranch}</code>)
              </>
            ) : null}
            .
          </p>
        </div>

        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        {savedAt && !error ? (
          <p className="text-sm text-muted-foreground">Saved.</p>
        ) : null}

        <div className="flex items-center gap-2 border-t pt-4">
          <Button type="submit" disabled={!dirty || saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={handleReset}
            disabled={!dirty || saving}
          >
            Reset
          </Button>
        </div>
      </form>
    </SectionCard>
  );
}
