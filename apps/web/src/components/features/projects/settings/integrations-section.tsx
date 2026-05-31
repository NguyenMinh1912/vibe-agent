import { Github } from "lucide-react";

import { SectionCard } from "./section-card";

export function IntegrationsSection() {
  return (
    <SectionCard
      id="integrations"
      title="Integrations"
      description="How vibe-agent talks to external services on your behalf."
    >
      <div className="space-y-2">
        <h3 className="text-sm font-medium flex items-center gap-2">
          <Github className="size-4" />
          GitHub
        </h3>
        <p className="text-xs text-muted-foreground">
          Pull requests are created and read through the GitHub CLI
          (&nbsp;<code className="rounded bg-muted px-1 py-0.5">gh</code>&nbsp;)
          using the credentials configured on the server. There&apos;s nothing
          to connect here — sign the server in once with{" "}
          <code className="rounded bg-muted px-1 py-0.5">gh auth login</code>{" "}
          and PRs for this project&apos;s repo will load automatically.
        </p>
      </div>
    </SectionCard>
  );
}
