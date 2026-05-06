"use client";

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

import { SectionCard } from "./section-card";

type Props = {
  project: ProjectDTO;
};

export function SessionsSection({ project }: Props) {
  const router = useRouter();
  const initial = project.previewScript ?? "";
  const [previewScript, setPreviewScript] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trimmed = previewScript.trim();
  const dirty = trimmed !== initial;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || saving) return;
    setError(null);
    setSavedAt(null);

    const patch = {
      previewScript: trimmed.length > 0 ? trimmed : null,
    };
    const parsed = UpdateProjectSchema.safeParse(patch);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateProjectRequest(project.id, parsed.data);
      setPreviewScript(updated.previewScript ?? "");
      setSavedAt(new Date().toISOString());
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setPreviewScript(initial);
    setError(null);
    setSavedAt(null);
  }

  return (
    <SectionCard
      id="sessions"
      title="Sessions"
      description="How vibe-agent runs Claude Code sessions and previews for issues in this project."
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
        <div className="space-y-2">
          <Label htmlFor="project-preview-script">Preview script</Label>
          <Input
            id="project-preview-script"
            value={previewScript}
            onChange={(e) => setPreviewScript(e.target.value)}
            maxLength={2048}
            spellCheck={false}
            autoComplete="off"
            placeholder="pnpm dev"
            disabled={saving}
            className="font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground">
            Shell command run when starting a preview session for an issue.
            Leave empty to disable.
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
