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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!trimmedToken || busy) return;
    setError(null);
    setSavedMessage(null);

    // The token is sent as a Bearer credential (a Bitbucket Access Token).
    const parsed = UpdateProjectSchema.safeParse({
      bitbucketToken: trimmedToken,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Invalid token");
      return;
    }

    setSaving(true);
    try {
      await updateProjectRequest(project.id, parsed.data);
      setToken("");
      setSavedMessage("Token saved.");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    if (busy) return;
    setError(null);
    setSavedMessage(null);
    setClearing(true);
    try {
      await updateProjectRequest(project.id, {
        bitbucketToken: null,
      });
      setToken("");
      setSavedMessage("Token removed.");
      router.refresh();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save");
    } finally {
      setClearing(false);
    }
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
          Pull requests use Bitbucket&apos;s REST API directly (no extra CLI),
          authenticated with a{" "}
          <a
            href="https://support.atlassian.com/bitbucket-cloud/docs/access-tokens/"
            target="_blank"
            rel="noreferrer"
            className="font-medium text-foreground underline"
          >
            Bitbucket Access Token
          </a>{" "}
          (workspace / project / repository, sent as a Bearer credential) with
          Pull&nbsp;requests: Write scope. Set one per project below, or provide{" "}
          <code className="rounded bg-muted px-1 py-0.5">BITBUCKET_ACCESS_TOKEN</code>{" "}
          on the server as a host-wide fallback.
        </p>
        <p className="text-xs text-muted-foreground">
          A per-project token is <strong>required</strong> when this
          project&apos;s{" "}
          <code className="rounded bg-muted px-1 py-0.5">origin</code> is an{" "}
          <strong>SSH</strong> remote. It&apos;s stored encrypted and overrides
          the host-wide env var.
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
                  : "Paste a Bitbucket Access Token"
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
