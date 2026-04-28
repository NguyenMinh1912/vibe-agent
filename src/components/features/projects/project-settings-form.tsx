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

type Props = {
  project: ProjectDTO;
};

export function ProjectSettingsForm({ project }: Props) {
  const router = useRouter();
  const [name, setName] = useState(project.name);
  const [repoPath, setRepoPath] = useState(project.repoPath);
  const [previewScript, setPreviewScript] = useState(
    project.previewScript ?? "",
  );
  const [vscodeSshHost, setVscodeSshHost] = useState(
    project.vscodeSshHost ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const trimmedName = name.trim();
  const trimmedRepo = repoPath.trim();
  const trimmedPreview = previewScript.trim();
  const trimmedSshHost = vscodeSshHost.trim();
  const currentPreview = project.previewScript ?? "";
  const currentSshHost = project.vscodeSshHost ?? "";
  const dirty =
    trimmedName !== project.name ||
    trimmedRepo !== project.repoPath ||
    trimmedPreview !== currentPreview ||
    trimmedSshHost !== currentSshHost;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || saving) return;
    setError(null);
    setSavedAt(null);

    const patch: {
      name?: string;
      repoPath?: string;
      previewScript?: string | null;
      vscodeSshHost?: string | null;
    } = {};
    if (trimmedName !== project.name) patch.name = trimmedName;
    if (trimmedRepo !== project.repoPath) patch.repoPath = trimmedRepo;
    if (trimmedPreview !== currentPreview) {
      patch.previewScript = trimmedPreview.length > 0 ? trimmedPreview : null;
    }
    if (trimmedSshHost !== currentSshHost) {
      patch.vscodeSshHost = trimmedSshHost.length > 0 ? trimmedSshHost : null;
    }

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
      setPreviewScript(updated.previewScript ?? "");
      setVscodeSshHost(updated.vscodeSshHost ?? "");
      setSavedAt(new Date().toISOString());
      router.refresh();
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : "Failed to save",
      );
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setName(project.name);
    setRepoPath(project.repoPath);
    setPreviewScript(project.previewScript ?? "");
    setVscodeSshHost(project.vscodeSshHost ?? "");
    setError(null);
    setSavedAt(null);
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6" noValidate>
      <div className="space-y-2">
        <Label htmlFor="project-name">Name</Label>
        <Input
          id="project-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          maxLength={100}
          disabled={saving}
        />
        <p className="text-xs text-muted-foreground">
          Display name for this project.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="project-repo-path">Repository path</Label>
        <Input
          id="project-repo-path"
          value={repoPath}
          onChange={(e) => setRepoPath(e.target.value)}
          required
          maxLength={1024}
          spellCheck={false}
          autoComplete="off"
          disabled={saving}
        />
        <p className="text-xs text-muted-foreground">
          Absolute path to the git repo where session worktrees will be
          created.
        </p>
      </div>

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
        />
        <p className="text-xs text-muted-foreground">
          Shell command run when starting a preview session for an issue.
          Leave empty to disable.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="project-vscode-ssh-host">VS Code SSH host</Label>
        <Input
          id="project-vscode-ssh-host"
          value={vscodeSshHost}
          onChange={(e) => setVscodeSshHost(e.target.value)}
          maxLength={255}
          spellCheck={false}
          autoComplete="off"
          placeholder="my-vps  or  user@host"
          disabled={saving}
        />
        <p className="text-xs text-muted-foreground">
          When set, &quot;Open in VS Code&quot; opens the worktree on your local
          machine via Remote-SSH (<code>vscode-remote://ssh-remote+&lt;host&gt;</code>)
          instead of running <code>code</code> on the server. Use the host
          alias from your local <code>~/.ssh/config</code>. Leave empty when
          this app runs on the same machine as your editor.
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

      <div className="flex items-center gap-2">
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
  );
}
