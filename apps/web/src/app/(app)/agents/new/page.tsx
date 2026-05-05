import { ChevronLeft } from "lucide-react";
import Link from "next/link";

import { AgentCreatePage } from "@/components/features/agents/agent-create-page";
import { listAllAiProviders } from "@/server/ai-providers";

export default async function NewAgentPage() {
  const providers = await listAllAiProviders();

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6">
      <Link
        href="/agents"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronLeft className="size-4" />
        All agents
      </Link>

      <header>
        <h1 className="text-lg font-semibold tracking-tight">New agent</h1>
        <p className="text-sm text-muted-foreground">
          Define a reusable agent with a provider, model, and execution mode.
        </p>
      </header>

      {providers.length === 0 ? (
        <div className="rounded-md border border-dashed border-border/60 bg-muted/20 p-4 text-sm text-muted-foreground">
          You need at least one AI provider before creating agents.{" "}
          <a
            href="/ai-providers"
            className="font-medium text-foreground underline-offset-2 hover:underline"
          >
            Add a provider
          </a>
          .
        </div>
      ) : null}

      <AgentCreatePage providers={providers} />
    </div>
  );
}
