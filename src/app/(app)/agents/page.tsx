import { AgentList } from "@/components/features/agents/agent-list";
import { NewAgentButton } from "@/components/features/agents/new-agent-button";
import { listAgents } from "@/server/agents";

export default async function AgentsPage() {
  const { items, total } = await listAgents({ page: 1, pageSize: 50 });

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

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border/60 bg-muted/20 p-12 text-center">
          <p className="text-sm text-muted-foreground">
            Agents are reusable templates with a model, execution mode, and
            prompt.
          </p>
          <NewAgentButton size="sm" label="Create your first agent" />
        </div>
      ) : (
        <AgentList agents={items} />
      )}
    </div>
  );
}
