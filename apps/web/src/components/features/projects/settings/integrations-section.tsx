import { Github, GitPullRequest } from "lucide-react";

import { SectionCard } from "./section-card";

export function IntegrationsSection() {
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
        here; just make sure the matching credentials below are configured on
        the server.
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

      <div className="space-y-2">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <GitPullRequest className="size-4" />
          Bitbucket Cloud
        </h3>
        <p className="text-xs text-muted-foreground">
          Pull requests use Bitbucket&apos;s REST API directly (no extra CLI).
          The project&apos;s <code className="rounded bg-muted px-1 py-0.5">origin</code>{" "}
          must be an <strong>HTTPS</strong> remote, and an app password (with
          Pull&nbsp;requests: Write scope) must be stored in git&apos;s HTTPS
          credential helper — the same secret used to push. Alternatively set{" "}
          <code className="rounded bg-muted px-1 py-0.5">BITBUCKET_ACCESS_TOKEN</code>{" "}
          (or{" "}
          <code className="rounded bg-muted px-1 py-0.5">BITBUCKET_USERNAME</code>{" "}
          +{" "}
          <code className="rounded bg-muted px-1 py-0.5">BITBUCKET_APP_PASSWORD</code>
          ) on the server. SSH remotes are push-only — PR actions need HTTPS.
        </p>
      </div>
    </SectionCard>
  );
}
