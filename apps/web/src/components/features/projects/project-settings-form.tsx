"use client";

import { FolderOpen } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ApiClientError, updateProjectRequest } from "@/lib/api-client";
import {
  UpdateProjectSchema,
  type ProjectDTO,
} from "@/lib/validations/project-schema";

import { DeleteProjectDialog } from "./delete-project-dialog";
import { FolderPickerDialog } from "./folder-picker-dialog";
import { GithubConnectSection } from "./github-connect-section";

type Props = {
  project: ProjectDTO;
};

export function ProjectSettingsForm({ project }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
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
  const [pickerOpen, setPickerOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  useEffect(() => {
    if (searchParams.get("github") !== "connected") return;
    if (project.github.connected && project.github.accountLogin) {
      toast.success(`Connected to GitHub as @${project.github.accountLogin}`);
    } else {
      toast.success("Connected to GitHub");
    }
    const url = new URL(window.location.href);
    url.searchParams.delete("github");
    router.replace(url.pathname + (url.search ? url.search : ""));
  }, [searchParams, project.github, router]);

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
    <>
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

        <details className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground [&[open]>summary]:mb-2">
          <summary className="cursor-pointer select-none font-medium text-foreground">
            How to set this up (one-time, on your local machine)
          </summary>
          <ol className="mt-2 list-decimal space-y-2 pl-5">
            <li>
              Install VS Code on your local machine and add the{" "}
              <a
                href="https://marketplace.visualstudio.com/items?itemName=ms-vscode-remote.remote-ssh"
                target="_blank"
                rel="noreferrer"
                className="underline"
              >
                Remote - SSH
              </a>{" "}
              extension.
            </li>
            <li>
              Make sure you can already SSH into the VPS from a terminal:
              <pre className="mt-1 overflow-x-auto rounded bg-background p-2 text-foreground">
                ssh user@your-vps.example.com
              </pre>
              If not, copy your public key with{" "}
              <code>ssh-copy-id user@your-vps.example.com</code> first.
            </li>
            <li>
              Add a host alias to <code>~/.ssh/config</code> on your local
              machine so you don&apos;t have to retype connection details:
              <pre className="mt-1 overflow-x-auto rounded bg-background p-2 text-foreground">
                {`Host my-vps
  HostName your-vps.example.com
  User your-user
  IdentityFile ~/.ssh/id_ed25519`}
              </pre>
            </li>
            <li>
              Verify the alias works: <code>ssh my-vps</code> should log you
              in without a password prompt.
            </li>
            <li>
              Enter the alias (<code>my-vps</code>) — or any{" "}
              <code>user@host</code> string — in the field above and save.
              Clicking &quot;Open in VS Code&quot; will now launch your local
              VS Code, which connects back to the VPS over SSH and opens the
              worktree.
            </li>
          </ol>
          <p className="mt-2">
            Tip: the URL we hand off is{" "}
            <code>
              vscode://vscode-remote/ssh-remote+&lt;host&gt;&lt;path&gt;
            </code>
            . Your browser must be allowed to open <code>vscode://</code>{" "}
            links — the first time, your OS will ask for permission.
          </p>
        </details>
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

    <GithubConnectSection project={project} />

    <div className="rounded-lg border border-destructive/40 p-4 space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-destructive">Danger zone</h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          Permanently delete this project and all of its issues, sessions, and
          git worktrees.
        </p>
      </div>
      <Button
        type="button"
        variant="destructive"
        size="sm"
        onClick={() => setDeleteOpen(true)}
      >
        Delete project
      </Button>
    </div>
    <FolderPickerDialog
      open={pickerOpen}
      initialPath={repoPath.trim() || undefined}
      onOpenChange={setPickerOpen}
      onSelect={(path) => setRepoPath(path)}
    />
    <DeleteProjectDialog
      open={deleteOpen}
      onOpenChange={setDeleteOpen}
      projectId={project.id}
      projectName={project.name}
    />
    </>
  );
}
