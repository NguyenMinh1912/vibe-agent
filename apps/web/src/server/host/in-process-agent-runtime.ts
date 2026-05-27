import "server-only";

import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import { getRuntime, listAllActiveRuns, runtimeForSession } from "./runtime/registry";

/**
 * In-process mirror of `apps/host/src/agent/runtime.ts`. Dispatches each
 * lifecycle call to a `CodingAgentRuntime` resolved from the runtime
 * registry — by `spec.runtime` for a fresh run, or by which runtime owns
 * the session's active run for the session-scoped operations.
 *
 * It still exists separately from the runtimes themselves because
 * `HostClient` talks in `AgentRunRequest` / `AgentRunResponse` (the wire
 * protocol) while each runtime works in its own domain types.
 */

export async function startAgentRunInProcess(
  spec: AgentRunRequest,
): Promise<AgentRunResponse> {
  if (runtimeForSession(spec.sessionId)) {
    throw new Error(`agent run already active for session ${spec.sessionId}`);
  }
  return getRuntime(spec.runtime).start(spec);
}

/**
 * Reattach is impossible for in-process runs — the runner lives in this
 * process and dies with it. The web reconciler marks orphaned rows as
 * failed at startup; nothing else calls this.
 */
export function reattachAgentRunInProcess(_req: AgentReattachRequest): void {
  // no-op
}

export async function cancelAgentRunInProcess(
  sessionId: string,
): Promise<void> {
  await runtimeForSession(sessionId)?.cancel(sessionId);
}

export function isAgentRunActiveInProcess(sessionId: string): boolean {
  return runtimeForSession(sessionId) !== undefined;
}

export function listActiveAgentRunsInProcess(): ActiveAgentRun[] {
  return listAllActiveRuns();
}

/**
 * Live `/context` breakdown for a session's running in-process agent.
 * Returns null when there's no active run, or when the owning runtime
 * doesn't support context usage. Callers cast the opaque value to the
 * concrete shape at the read site.
 */
export async function getAgentContextUsageInProcess(
  sessionId: string,
): Promise<unknown | null> {
  const runtime = runtimeForSession(sessionId);
  if (!runtime) return null;
  return runtime.getContextUsage(sessionId);
}
