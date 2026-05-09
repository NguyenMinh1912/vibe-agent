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

export function EditorSection({ project }: Props) {
  const router = useRouter();
  const initial = project.vscodeSshHost ?? "";
  const [vscodeSshHost, setVscodeSshHost] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const trimmed = vscodeSshHost.trim();
  const dirty = trimmed !== initial;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || saving) return;
    setError(null);
    setSavedAt(null);

    const patch = {
      vscodeSshHost: trimmed.length > 0 ? trimmed : null,
    };
    const parsed = UpdateProjectSchema.safeParse(patch);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid input");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateProjectRequest(project.id, parsed.data);
      setVscodeSshHost(updated.vscodeSshHost ?? "");
      setSavedAt(new Date().toISOString());
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  function handleReset() {
    setVscodeSshHost(initial);
    setError(null);
    setSavedAt(null);
  }

  return (
    <SectionCard
      id="editor"
      title="Editor"
      description='How "Open in VS Code" launches the worktree on your machine.'
    >
      <form onSubmit={handleSubmit} className="space-y-5" noValidate>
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
            className="font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground">
            When set, &quot;Open in VS Code&quot; opens the worktree on your
            local machine via Remote-SSH (
            <code>vscode-remote://ssh-remote+&lt;host&gt;</code>) instead of
            running <code>code</code> on the server. Use the host alias from
            your local <code>~/.ssh/config</code>. Leave empty when this app
            runs on the same machine as your editor.
          </p>

          <details className="mt-2 rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground [&[open]>summary]:mb-2">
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
