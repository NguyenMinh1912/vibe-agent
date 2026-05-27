import "server-only";

import type {
  AgentEventStreamParams,
  AgentRunChunk,
} from "@vibe/host-protocol";

import { getRuntime, runtimeForSession } from "./runtime/registry";

/**
 * In-process equivalent of the host's `agent-events` WS subscription.
 * Forwards to the async generator of whichever runtime owns the
 * session's active run. Kept separate from `in-process-agent-runtime.ts`
 * because the HostClient surface separates lifecycle (run/cancel/reattach)
 * from streaming. Falls back to the default runtime when no run is
 * registered yet, preserving the prior "throws if inactive" behavior.
 */
export async function* inProcessStreamAgentRun(
  params: AgentEventStreamParams,
  signal: AbortSignal,
): AsyncGenerator<AgentRunChunk, void, unknown> {
  const runtime = runtimeForSession(params.sessionId) ?? getRuntime("sdk");
  yield* runtime.stream(params.sessionId, signal);
}
