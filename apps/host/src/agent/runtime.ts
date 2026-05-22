import type { SDKControlGetContextUsageResponse } from "@anthropic-ai/claude-agent-sdk";
import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import { upsertRunningRun } from "../db";

import { SdkRunController } from "./sdk-runner";
import type { RunSubscriber } from "./subscriber";

/**
 * Composition root for the host's agent runtime. Keeps a Map of active
 * `SdkRunController`s keyed by sessionId — each owns its `query()`
 * loop, persists each SDKMessage into `agent_events`, and broadcasts
 * to subscribers.
 *
 * The legacy CLI runner is gone (VIBE-178 Phase 4b). Reattach is a
 * no-op for the same reason it always was on the SDK path: the runner
 * lives in this process and cannot survive a restart.
 */

export type AgentRunControllerLike = {
  readonly sessionId: string;
  readonly processName: string;
  readonly startedAt: number;
  cancel(): void;
  subscribe(fromOffset: number, sub: RunSubscriber, signal: AbortSignal): void;
  getContextUsage(): Promise<SDKControlGetContextUsageResponse | null>;
};

const controllers = new Map<string, AgentRunControllerLike>();

function deregister(sessionId: string): void {
  controllers.delete(sessionId);
}

/**
 * Empty paths returned to the web side — the wire schema still has
 * them so callers don't break, but the SDK runtime owns no temp files.
 */
function emptyLaunchResponse(processName: string): AgentRunResponse {
  return {
    processName,
    ndjsonPath: "",
    errPath: "",
    exitPath: "",
    scriptPath: "",
    promptPath: "",
    mcpConfigPath: "",
    systemPromptPath: "",
  };
}

export async function startAgentRun(
  spec: AgentRunRequest,
): Promise<AgentRunResponse> {
  if (controllers.has(spec.sessionId)) {
    throw new Error(`agent run already active for session ${spec.sessionId}`);
  }
  const controller = new SdkRunController({ spec, onFinished: deregister });
  upsertRunningRun({
    sessionId: spec.sessionId,
    processName: controller.processName,
    ndjsonOffset: 0,
  });
  controllers.set(spec.sessionId, controller);
  controller.start();
  return emptyLaunchResponse(controller.processName);
}

/**
 * SDK runs die with the host — there's nothing to reattach to. The
 * web reconciler marks orphaned `vibesdk-*` rows as failed at
 * startup; this stub stays on the wire so older callers (and the
 * agent-link RPC table) don't break.
 */
export function reattachAgentRun(_req: AgentReattachRequest): void {
  // no-op
}

/**
 * Mark the controller as cancelled and abort its underlying
 * AbortController. The SDK loop bails on the next iteration and
 * `finalize()` emits a `run_status` chunk with status="cancelled".
 *
 * No-op when no controller exists for the session.
 */
export function cancelAgentRun(sessionId: string): void {
  const controller = controllers.get(sessionId);
  if (!controller) return;
  controller.cancel();
}

export function isAgentRunActive(sessionId: string): boolean {
  return controllers.has(sessionId);
}

export function getController(
  sessionId: string,
): AgentRunControllerLike | undefined {
  return controllers.get(sessionId);
}

export function listActiveAgentRuns(): ActiveAgentRun[] {
  return Array.from(controllers.values()).map((c) => ({
    sessionId: c.sessionId,
    processName: c.processName,
    startedAt: new Date(c.startedAt).toISOString(),
  }));
}

/**
 * Returns the live `/context` breakdown for a session's running agent,
 * or null when no controller is registered (session stopped, never
 * started, or the run already finalized).
 */
export async function getAgentContextUsage(
  sessionId: string,
): Promise<SDKControlGetContextUsageResponse | null> {
  const controller = controllers.get(sessionId);
  if (!controller) return null;
  return controller.getContextUsage();
}
