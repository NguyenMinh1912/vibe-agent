import "server-only";

import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import { ProcessLauncher } from "@/server/sessions/agent/process-launcher";
import { tmuxKillSession } from "@/server/sessions/tmux";

/**
 * In-process mirror of `apps/host/src/agent/runtime.ts`. When no
 * host is paired (or the call has no `hostId` context), the web app's
 * HostClient routes `runAgent` / `cancelAgentRun` / `reattachAgentRun`
 * / `listActiveAgentRuns` here so the same code paths run as on the
 * agent-link — just without crossing the WS boundary.
 *
 * The streaming side is implemented separately in
 * `in-process-agent-run.ts` because it has its own
 * (tail + exit-poll) machinery.
 */

export type InProcessRunEntry = {
  sessionId: string;
  tmuxName: string;
  ndjsonPath: string;
  errPath: string;
  exitPath: string;
  scriptPath: string;
  promptPath: string;
  mcpConfigPath: string;
  systemPromptPath: string;
  startedAt: number;
  cancelled: boolean;
};

const runs = new Map<string, InProcessRunEntry>();
const launcher = new ProcessLauncher();

export async function startAgentRunInProcess(
  spec: AgentRunRequest,
): Promise<AgentRunResponse> {
  if (runs.has(spec.sessionId)) {
    throw new Error(
      `agent run already active for session ${spec.sessionId}`,
    );
  }
  if (process.env.VIBE_AGENT_RUNTIME?.trim().toLowerCase() === "sdk") {
    // The SDK runner lives in apps/host and writes to the host's
    // SQLite store; there's no in-process variant yet. Fail loudly so
    // the operator knows to either start a paired host or flip the
    // flag off. See VIBE-178 plan Phase 3.
    throw new Error(
      "VIBE_AGENT_RUNTIME=sdk requires a paired host service. " +
        "Start it with `pnpm host:dev` (and register it via /hosts) or " +
        "unset VIBE_AGENT_RUNTIME to use the legacy in-process CLI launcher.",
    );
  }
  const result = await launcher.launch(spec);
  runs.set(spec.sessionId, {
    sessionId: spec.sessionId,
    tmuxName: result.tmuxName,
    ndjsonPath: result.ndjsonPath,
    errPath: result.errPath,
    exitPath: result.exitPath,
    scriptPath: result.scriptPath,
    promptPath: result.promptPath,
    mcpConfigPath: result.mcpConfigPath,
    systemPromptPath: result.systemPromptPath,
    startedAt: Date.now(),
    cancelled: false,
  });
  return result;
}

export function reattachAgentRunInProcess(req: AgentReattachRequest): void {
  if (runs.has(req.sessionId)) return;
  runs.set(req.sessionId, {
    sessionId: req.sessionId,
    tmuxName: req.tmuxName,
    ndjsonPath: req.ndjsonPath,
    errPath: req.errPath,
    exitPath: req.exitPath,
    scriptPath: req.scriptPath,
    promptPath: req.promptPath,
    mcpConfigPath: req.mcpConfigPath,
    systemPromptPath: req.systemPromptPath,
    startedAt: Date.now(),
    cancelled: false,
  });
}

export async function cancelAgentRunInProcess(
  sessionId: string,
): Promise<void> {
  const entry = runs.get(sessionId);
  if (!entry) return;
  entry.cancelled = true;
  await tmuxKillSession(entry.tmuxName);
}

export function isAgentRunActiveInProcess(sessionId: string): boolean {
  return runs.has(sessionId);
}

export function getRunEntryInProcess(
  sessionId: string,
): InProcessRunEntry | undefined {
  return runs.get(sessionId);
}

export function deregisterRunInProcess(sessionId: string): void {
  runs.delete(sessionId);
}

export function listActiveAgentRunsInProcess(): ActiveAgentRun[] {
  return Array.from(runs.values()).map((entry) => ({
    sessionId: entry.sessionId,
    tmuxName: entry.tmuxName,
    startedAt: new Date(entry.startedAt).toISOString(),
  }));
}
