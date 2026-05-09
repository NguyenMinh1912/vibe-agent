"use client";

import { FolderOpen } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError, updateProjectRequest } from "@/lib/api-client";
import {
  UpdateProjectSchema,
  type ProjectDTO,
} from "@/lib/validations/project-schema";

import { FolderPickerDialog } from "../folder-picker-dialog";
import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

export function GeneralSection({ project }: Props) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [repoPath, setRepoPath] = useState(project.repoPath);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trimmedName = name.trim();
  const trimmedRepo = repoPath.trim();
  const dirty =
    trimmedName !== project.name || trimmedRepo !== project.repoPath;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || saving) return;
    setError(null);
    setSavedAt(null);

    const patch: { name?: string; repoPath?: string } = {};
    if (trimmedName !== project.name) patch.name = trimmedName;
    if (trimmedRepo !== project.repoPath) patch.repoPath = trimmedRepo;

    const parsed = UpdateProjectSchema.safeParse(patch);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateProjectRequest(project.id, parsed.data);
      setName(updated.name);
      setRepoPath(updated.repoPath);
      setSavedAt(new Date().toISOString());
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setName(project.name);
    setRepoPath(project.repoPath);
    setError(null);
    setSavedAt(null);
  }

  return (
    <SectionCard
      id="general"
      title="General"
      description="Display name and repository path for this project."
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="project-name">Project name</Label>
          <Input
            id="project-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={100}
            disabled={saving}
          />
          <p className="text-xs text-muted-foreground">
            Display name shown across the app.
          </p>
        </div>

        <div className="space-y-2">
          <Label htmlFor="project-repo-path">Repository path</Label>
          <div className="flex gap-2">
            <Input
              id="project-repo-path"
              value={repoPath}
              onChange={(e) => setRepoPath(e.target.value)}
              required
              maxLength={1024}
              spellCheck={false}
              autoComplete="off"
              disabled={saving}
              className="font-mono text-sm"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setPickerOpen(true)}
              disabled={saving}
            >
              <FolderOpen className="size-4" />
              Browse
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Absolute path to the git repo where session worktrees will be
            created.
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

      <FolderPickerDialog
        open={pickerOpen}
        initialPath={repoPath.trim() || undefined}
        onOpenChange={setPickerOpen}
        onSelect={(path) => setRepoPath(path)}
      />
    </SectionCard>
  );
}
