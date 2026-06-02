import "server-only";

import {
  buildAgentRoster,
  templateUsesRoster,
} from "@/lib/sessions/agent-roster";

import { listAllAgents } from "./agent.repository";

// Build the {{agent_roster}} substitution value for a launch. Returns an
// empty string when none of the provided templates reference the roster, so
// the common (non-orchestrator) case skips the DB read entirely. The agents
// row already satisfies the RosterAgent shape structurally.
export async function resolveAgentRoster({
  selfAgentId,
  templates,
}: {
  selfAgentId?: string;
  templates: Array<string | null | undefined>;
}): Promise<string> {
  if (!templateUsesRoster(...templates)) return "";
  const agents = await listAllAgents();
  return buildAgentRoster(agents, { selfAgentId });
}
