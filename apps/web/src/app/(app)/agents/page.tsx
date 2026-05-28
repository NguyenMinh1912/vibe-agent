import { AgentList } from "@/components/features/agents/agent-list";
import { AgentTemplateGallery } from "@/components/features/agents/agent-template-gallery";
import { NewAgentButton } from "@/components/features/agents/new-agent-button";
import { AGENT_TEMPLATES } from "@/lib/agent-catalog";
import { listAgents } from "@/server/agents";
import { listAllAiProviders } from "@/server/ai-providers";

export default async function AgentsPage() {
  const [{ items, total }, providers] = await Promise.all([
    listAgents({ page: 1, pageSize: 50 }),
    listAllAiProviders(),
  ]);

  const noProviders = providers.length === 0;

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Agents</h1>
          <p className="text-sm text-muted-foreground">
            {total === 0
              ? "No agents yet."
              : `${total} agent${total === 1 ? "" : "s"}`}
          </p>
        </div>
        <NewAgentButton size="sm" />
      </header>

      {noProviders ? (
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

      <section className="space-y-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Your Agents</h2>
          <p className="text-xs text-muted-foreground">
            Agents you&apos;ve created — reusable templates with a provider,
            model, execution mode, and prompt.
          </p>
        </div>
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
            <p className="text-sm text-muted-foreground">
              You don&apos;t have any agents yet.
            </p>
            <NewAgentButton size="sm" label="Create your first agent" />
          </div>
        ) : (
          <AgentList agents={items} providers={providers} />
        )}
      </section>

      <AgentTemplateGallery templates={AGENT_TEMPLATES} disabled={noProviders} />
    </div>
  );
}
