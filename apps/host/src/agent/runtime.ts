import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import { tmuxKillSession } from "../tmux";

import { launchAgent } from "./launcher";
import { RunRegistry, type RunEntry } from "./registry";

/**
 * Composition root for the host's agent runtime. Owns the singleton
 * RunRegistry and exposes the lifecycle operations that the HTTP routes
 * and agent-events stream handler delegate to.
 *
 * The runtime is intentionally narrow: it does not own a persistent tail
 * loop in Phase B — each agent-events subscription tails the NDJSON file
 * for itself (see streaming/agent-events.ts). The runtime is here to
 * make "is there a run for this session?" and "cancel that run" routes
 * O(1) without scraping tmux ls, and to expose a uniform shape for
 * Phase C when run_state moves into SQLite.
 */
const registry = new RunRegistry();

export async function startAgentRun(
  spec: AgentRunRequest,
): Promise<AgentRunResponse> {
  if (registry.has(spec.sessionId)) {
    // Caller is responsible for not double-launching, but defend in
    // depth — leaking a tmux session here is hard to clean up.
    throw new Error(`agent run already active for session ${spec.sessionId}`);
  }
  const result = await launchAgent(spec);
  registry.register({
    sessionId: spec.sessionId,
    tmuxName: result.tmuxName,
    ndjsonPath: result.ndjsonPath,
    errPath: result.errPath,
    exitPath: result.exitPath,
    scriptPath: result.scriptPath,
    promptPath: result.promptPath,
    mcpConfigPath: result.mcpConfigPath,
    startedAt: Date.now(),
    cancelled: false,
  });
  return result;
}

/**
 * Idempotently register an already-launched run. Used by the web's
 * reconciler post-restart: if web boots and finds a session row with
 * agentRunStatus='running', it tells the host "this tmux is still alive,
 * track it" so cancel + active-list keep working.
 */
export function reattachAgentRun(req: AgentReattachRequest): void {
  if (registry.has(req.sessionId)) return;
  registry.register({
    sessionId: req.sessionId,
    tmuxName: req.tmuxName,
    ndjsonPath: req.ndjsonPath,
    errPath: req.errPath,
    exitPath: req.exitPath,
    scriptPath: req.scriptPath,
    promptPath: req.promptPath,
    mcpConfigPath: req.mcpConfigPath,
    startedAt: Date.now(),
    cancelled: false,
  });
}

/**
 * Mark the session as cancelled and SIGKILL the tmux pane (which kills
 * claude + any tool subprocesses). The agent-events stream's exit-poll
 * notices tmux is gone and emits a run_status chunk with status:
 * "cancelled" because the registry entry's cancelled flag is set.
 *
 * No-op when no run is registered for the session — the route handler
 * still returns 200 so the UI's cancel button doesn't break on stale
 * state.
 */
export async function cancelAgentRun(sessionId: string): Promise<void> {
  const entry = registry.get(sessionId);
  if (!entry) return;
  registry.markCancelled(sessionId);
  await tmuxKillSession(entry.tmuxName);
}

export function isAgentRunActive(sessionId: string): boolean {
  return registry.has(sessionId);
}

export function getRunEntry(sessionId: string): RunEntry | undefined {
  return registry.get(sessionId);
}

export function deregisterRun(sessionId: string): void {
  registry.remove(sessionId);
}

export function listActiveAgentRuns(): ActiveAgentRun[] {
  return registry.list().map((entry) => ({
    sessionId: entry.sessionId,
    tmuxName: entry.tmuxName,
    startedAt: new Date(entry.startedAt).toISOString(),
  }));
}
