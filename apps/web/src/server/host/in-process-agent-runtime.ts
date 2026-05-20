import "server-only";

import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import { ProcessLauncher } from "@/server/sessions/agent/process-launcher";
import { tmuxKillSession } from "@/server/sessions/tmux";

import {
  cancelSdkRunInProcess,
  isSdkRunActiveInProcess,
  listSdkRunsInProcess,
  startSdkAgentRunInProcess,
} from "./in-process-sdk";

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
  if (runs.has(spec.sessionId) || isSdkRunActiveInProcess(spec.sessionId)) {
    throw new Error(
      `agent run already active for session ${spec.sessionId}`,
    );
  }
  // SDK is default (VIBE-178). Set VIBE_AGENT_RUNTIME=cli on the web
  // process to fall back to the legacy tmux launcher.
  if (process.env.VIBE_AGENT_RUNTIME?.trim().toLowerCase() !== "cli") {
    return startSdkAgentRunInProcess(spec);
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
  if (req.tmuxName.startsWith("vibesdk-")) {
    // SDK runs don't survive a web restart — in-process SDK has no
    // detached state. The reconciler treats `vibesdk-*` rows as failed
    // before this is even called; this guard is belt-and-braces.
    return;
  }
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
  if (isSdkRunActiveInProcess(sessionId)) {
    await cancelSdkRunInProcess(sessionId);
    return;
  }
  const entry = runs.get(sessionId);
  if (!entry) return;
  entry.cancelled = true;
  await tmuxKillSession(entry.tmuxName);
}

export function isAgentRunActiveInProcess(sessionId: string): boolean {
  return runs.has(sessionId) || isSdkRunActiveInProcess(sessionId);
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
  const cli: ActiveAgentRun[] = Array.from(runs.values()).map((entry) => ({
    sessionId: entry.sessionId,
    tmuxName: entry.tmuxName,
    startedAt: new Date(entry.startedAt).toISOString(),
  }));
  const sdk: ActiveAgentRun[] = listSdkRunsInProcess().map((entry) => ({
    sessionId: entry.sessionId,
    tmuxName: entry.tmuxName,
    startedAt: new Date(entry.startedAt).toISOString(),
  }));
  return [...cli, ...sdk];
}
