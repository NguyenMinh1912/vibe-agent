import "server-only";

import { buildTeamRosterSystemBlock } from "@/lib/sessions/agent-prompt";

import { listAllAgents } from "./agent.repository";

// Resolve the team-roster system-prompt block for a launch: read the
// workspace's agents and render them, annotating `selfAgentId` as "(you)".
// Injected into every agent's system prompt at launch (VIBE-334) so each
// agent knows its teammates. Returns "" when there are no agents.
//
// Unlike the reverted VIBE-331 `resolveAgentRoster`, this is unconditional
// (no `{{agent_roster}}` placeholder gate) — the caller always appends the
// returned block, and an empty workspace simply yields "".
export async function resolveTeamRoster(selfAgentId?: string): Promise<string> {
  const agents = await listAllAgents();
  return buildTeamRosterSystemBlock(agents, selfAgentId);
}
