import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import { upsertRunningRun } from "../db";

import { launchAgent } from "./launcher";
import { RunController } from "./run-controller";

/**
 * Composition root for the host's agent runtime. Keeps a Map of active
 * RunControllers keyed by sessionId. Each controller owns the per-run
 * tail loop, exit-poll, SQLite writes, and subscriber bus.
 *
 * Phase C: every controller writes events to host SQLite as the source
 * of truth. Phase D will add the outbox relay that drains those events
 * to web's Postgres.
 */

const controllers = new Map<string, RunController>();

function deregister(sessionId: string): void {
  controllers.delete(sessionId);
}

export async function startAgentRun(
  spec: AgentRunRequest,
): Promise<AgentRunResponse> {
  if (controllers.has(spec.sessionId)) {
    throw new Error(`agent run already active for session ${spec.sessionId}`);
  }
  const result = await launchAgent(spec);
  upsertRunningRun({
    sessionId: spec.sessionId,
    tmuxName: result.tmuxName,
    ndjsonOffset: 0,
  });
  const controller = new RunController({
    sessionId: spec.sessionId,
    tmuxName: result.tmuxName,
    ndjsonPath: result.ndjsonPath,
    errPath: result.errPath,
    exitPath: result.exitPath,
    scriptPath: result.scriptPath,
    promptPath: result.promptPath,
    mcpConfigPath: result.mcpConfigPath,
    systemPromptPath: result.systemPromptPath,
    fromOffset: 0,
    onFinished: deregister,
  });
  controllers.set(spec.sessionId, controller);
  controller.start();
  return result;
}

/**
 * Idempotently register an already-launched run with the host runtime
 * and start the tail/poll loop. Used by the web reconciler post-restart
 * so cancel + the agent-events stream keep working on sessions started
 * by a prior host (or a prior web) process.
 */
export function reattachAgentRun(req: AgentReattachRequest): void {
  if (controllers.has(req.sessionId)) return;
  upsertRunningRun({
    sessionId: req.sessionId,
    tmuxName: req.tmuxName,
    ndjsonOffset: req.fromOffset,
  });
  const controller = new RunController({
    sessionId: req.sessionId,
    tmuxName: req.tmuxName,
    ndjsonPath: req.ndjsonPath,
    errPath: req.errPath,
    exitPath: req.exitPath,
    scriptPath: req.scriptPath,
    promptPath: req.promptPath,
    mcpConfigPath: req.mcpConfigPath,
    systemPromptPath: req.systemPromptPath,
    fromOffset: req.fromOffset,
    onFinished: deregister,
  });
  controllers.set(req.sessionId, controller);
  controller.start();
}

/**
 * Mark the controller as cancelled and SIGKILL its tmux pane. The
 * controller's exit-poll picks up the missing session within 500ms and
 * emits a run_status chunk with status="cancelled" because the
 * cancelled flag is set.
 *
 * No-op when no controller exists for the session — keeps the cancel
 * button no-throw on stale state.
 */
export function cancelAgentRun(sessionId: string): void {
  const controller = controllers.get(sessionId);
  if (!controller) return;
  controller.cancel();
}

export function isAgentRunActive(sessionId: string): boolean {
  return controllers.has(sessionId);
}

export function getController(sessionId: string): RunController | undefined {
  return controllers.get(sessionId);
}

export function listActiveAgentRuns(): ActiveAgentRun[] {
  return Array.from(controllers.values()).map((c) => ({
    sessionId: c.sessionId,
    tmuxName: c.tmuxName,
    startedAt: new Date(c.startedAt).toISOString(),
  }));
}
