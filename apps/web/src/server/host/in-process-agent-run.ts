import "server-only";

import type {
  AgentEventStreamParams,
  AgentRunChunk,
} from "@vibe/host-protocol";

import { inProcessStreamSdkRun } from "./in-process-sdk";

/**
 * In-process equivalent of the host's `agent-events` WS subscription.
 * With the SDK as the only runtime (VIBE-178 Phase 4b) this is a thin
 * adapter that forwards to the SDK driver's async generator. Kept
 * separate from `in-process-agent-runtime.ts` because the HostClient
 * surface separates lifecycle (run/cancel/reattach) from streaming.
 */
export async function* inProcessStreamAgentRun(
  params: AgentEventStreamParams,
  signal: AbortSignal,
): AsyncGenerator<AgentRunChunk, void, unknown> {
  yield* inProcessStreamSdkRun(params.sessionId, signal);
}
