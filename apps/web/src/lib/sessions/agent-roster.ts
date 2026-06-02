// Pure helpers for rendering the workspace agent roster into a prompt.
// Runtime-agnostic (no DB / server imports) so both the launch path and the
// create-agent dialog preview can share them, and so the formatting is unit
// testable in isolation. The server-side fetch + assembly lives in
// `@/server/agents` (resolveAgentRoster).

// The {{variable}} an orchestrator template embeds to get the team roster.
export const AGENT_ROSTER_PLACEHOLDER = "agent_roster";

// Stand-in shown wherever the live roster isn't available (the client-side
// create-agent preview). Keeps the preview honest without a round-trip.
export const AGENT_ROSTER_PREVIEW_NOTE =
  "‹the live agent roster is injected here when the agent runs›";

// The minimal shape buildAgentRoster needs — a structural subset of the
// `agents` row, so both an Agent and the AgentDTO satisfy it.
export interface RosterAgent {
  id: string;
  name: string;
  description: string | null;
  executionMode: string;
  mcpAllowedTools: string[];
}

// Defensive bounds so a large workspace can't blow up the system prompt.
const MAX_ROSTER_AGENTS = 30;
const MAX_DESCRIPTION_LEN = 200;

// An agent that can itself dispatch work is an orchestrator; everyone else
// is a specialist. Mirrors the recursion guard in start_issue_agent.
export function isOrchestratorAgent(tools: readonly string[]): boolean {
  return tools.includes("start_issue_agent");
}

// True when any of the given templates references {{agent_roster}}, so a
// caller can skip the agent fetch entirely when no roster is needed.
export function templateUsesRoster(
  ...templates: Array<string | null | undefined>
): boolean {
  const token = `{{${AGENT_ROSTER_PLACEHOLDER}}}`;
  return templates.some((t) => typeof t === "string" && t.includes(token));
}

function truncate(text: string, max: number): string {
  const t = text.trim();
  return t.length <= max ? t : `${t.slice(0, max - 1).trimEnd()}…`;
}

// Render the workspace agents as a compact markdown list an orchestrator can
// read to route work: name, id (needed for start_issue_agent), role,
// execution mode, and the routing-hint description. The caller's own agent
// is annotated "(you)".
export function buildAgentRoster(
  agents: readonly RosterAgent[],
  opts: { selfAgentId?: string } = {},
): string {
  if (agents.length === 0) {
    return "(no agents are configured in this workspace yet)";
  }
  const lines = agents.slice(0, MAX_ROSTER_AGENTS).map((a) => {
    const role = isOrchestratorAgent(a.mcpAllowedTools)
      ? "orchestrator"
      : "specialist";
    const self = a.id === opts.selfAgentId ? " (you)" : "";
    const desc = a.description
      ? ` — ${truncate(a.description, MAX_DESCRIPTION_LEN)}`
      : "";
    return `- **${a.name}**${self} \`${a.id}\` — ${role}, mode: ${a.executionMode}${desc}`;
  });
  if (agents.length > MAX_ROSTER_AGENTS) {
    const rest = agents.length - MAX_ROSTER_AGENTS;
    lines.push(`- …and ${rest} more (use \`list_agents\` to see all).`);
  }
  return lines.join("\n");
}
