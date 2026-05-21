import "server-only";

import type { SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import {
  cancelSdkRunInProcess,
  getSdkContextUsageInProcess,
  isSdkRunActiveInProcess,
  listSdkRunsInProcess,
  startSdkAgentRunInProcess,
} from "./in-process-sdk";

/**
 * In-process mirror of `apps/host/src/agent/runtime.ts`. With the SDK
 * runtime as the only path (VIBE-178 Phase 4b), this module is a thin
 * adapter over `in-process-sdk.ts`. It still exists separately because
 * `HostClient` and its in-process implementation talk in
 * `AgentRunRequest` / `AgentRunResponse` (the wire protocol) while
 * `in-process-sdk` works in domain types.
 */

export async function startAgentRunInProcess(
  spec: AgentRunRequest,
): Promise<AgentRunResponse> {
  if (isSdkRunActiveInProcess(spec.sessionId)) {
    throw new Error(`agent run already active for session ${spec.sessionId}`);
  }
  return startSdkAgentRunInProcess(spec);
}

/**
 * Reattach is impossible for SDK runs — the runner lives in this
 * process and dies with it. The web reconciler marks orphaned rows as
 * failed at startup; nothing else calls this.
 */
export function reattachAgentRunInProcess(_req: AgentReattachRequest): void {
  // no-op
}

export async function cancelAgentRunInProcess(
  sessionId: string,
): Promise<void> {
  await cancelSdkRunInProcess(sessionId);
}

export function isAgentRunActiveInProcess(sessionId: string): boolean {
  return isSdkRunActiveInProcess(sessionId);
}

export function listActiveAgentRunsInProcess(): ActiveAgentRun[] {
  return listSdkRunsInProcess().map((entry) => ({
    sessionId: entry.sessionId,
    processName: entry.processName,
    startedAt: new Date(entry.startedAt).toISOString(),
  }));
}

/**
 * Live `/context` breakdown for a session's running in-process agent.
 * Returns null when there's no active run (session stopped, never
 * started, or already finalized).
 */
export async function getAgentContextUsageInProcess(
  sessionId: string,
): Promise<SDKControlGetContextUsageResponse | null> {
  return getSdkContextUsageInProcess(sessionId);
}
