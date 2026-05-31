"use client";

import { CheckCircle2, Github, GitPullRequest } from "lucide-react";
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

export function IntegrationsSection({ project }: Props) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [saving, setSaving] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const busy = saving || clearing;
  const trimmedToken = token.trim();

  async function saveToken(value: string | null) {
    setError(null);
    setSavedMessage(null);

    const parsed = UpdateProjectSchema.safeParse({ bitbucketToken: value });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid token");
      return false;
    }

    try {
      await updateProjectRequest(project.id, parsed.data);
      setToken("");
      setSavedMessage(
        value === null ? "Token removed." : "Token saved.",
      );
      router.refresh();
      return true;
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save");
      return false;
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmedToken || busy) return;
    setSaving(true);
    await saveToken(trimmedToken);
    setSaving(false);
  }

  async function handleClear() {
    if (busy) return;
    setClearing(true);
    await saveToken(null);
    setClearing(false);
  }

  return (
    <SectionCard
      id="integrations"
      title="Integrations"
      description="How vibe-agent talks to external services on your behalf."
    >
      <p className="text-xs text-muted-foreground">
        The pull-request provider is detected automatically from this
        project&apos;s <code className="rounded bg-muted px-1 py-0.5">origin</code>{" "}
        remote — GitHub or Bitbucket Cloud. There&apos;s nothing to connect
        here; just make sure the matching credentials below are configured.
      </p>

      <div className="space-y-2">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <Github className="size-4" />
          GitHub
        </h3>
        <p className="text-xs text-muted-foreground">
          Pull requests are created and read through the GitHub CLI
          (&nbsp;<code className="rounded bg-muted px-1 py-0.5">gh</code>&nbsp;)
          using the credentials configured on the server. Sign the server in
          once with{" "}
          <code className="rounded bg-muted px-1 py-0.5">gh auth login</code>{" "}
          and PRs for this project&apos;s repo will load automatically.
        </p>
      </div>

      <div className="space-y-3">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <GitPullRequest className="size-4" />
          Bitbucket Cloud
        </h3>
        <p className="text-xs text-muted-foreground">
          Pull requests use Bitbucket&apos;s REST API directly (no extra CLI).
          For an <strong>HTTPS</strong> remote, vibe-agent reuses the app
          password stored in git&apos;s credential helper (it needs
          Pull&nbsp;requests: Write scope), or the{" "}
          <code className="rounded bg-muted px-1 py-0.5">BITBUCKET_ACCESS_TOKEN</code>{" "}
          /{" "}
          <code className="rounded bg-muted px-1 py-0.5">BITBUCKET_USERNAME</code>{" "}
          +{" "}
          <code className="rounded bg-muted px-1 py-0.5">BITBUCKET_APP_PASSWORD</code>{" "}
          env vars on the server.
        </p>
        <p className="text-xs text-muted-foreground">
          If this project&apos;s <code className="rounded bg-muted px-1 py-0.5">origin</code>{" "}
          is an <strong>SSH</strong> remote (push-only, no HTTPS credential to
          borrow), add a Bitbucket{" "}
          <a
            href="https://support.atlassian.com/bitbucket-cloud/docs/access-tokens/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline"
          >
            access token
          </a>{" "}
          below (Pull&nbsp;requests: Write scope). It&apos;s stored encrypted
          and used as the fallback credential. A token set here also overrides
          the git credential / env vars above.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="space-y-2">
            <Label htmlFor="bitbucket-token">
              Bitbucket access token
            </Label>
            {project.hasBitbucketToken ? (
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckCircle2 className="size-3.5 text-emerald-600" />
                A token is configured. Enter a new one to replace it, or remove
                it.
              </p>
            ) : null}
            <Input
              id="bitbucket-token"
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder={
                project.hasBitbucketToken
                  ? "Enter a new token to replace"
                  : "Paste a Bitbucket access token"
              }
              maxLength={1024}
              spellCheck={false}
              autoComplete="off"
              disabled={busy}
              className="font-mono text-sm"
            />
          </div>

          {error ? (
            <p className="text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          {savedMessage && !error ? (
            <p className="text-sm text-muted-foreground">{savedMessage}</p>
          ) : null}

          <div className="flex items-center gap-2">
            <Button type="submit" disabled={!trimmedToken || busy}>
              {saving ? "Saving…" : "Save token"}
            </Button>
            {project.hasBitbucketToken ? (
              <Button
                type="button"
                variant="ghost"
                onClick={handleClear}
                disabled={busy}
              >
                {clearing ? "Removing…" : "Remove token"}
              </Button>
            ) : null}
          </div>
        </form>
      </div>
    </SectionCard>
  );
}
