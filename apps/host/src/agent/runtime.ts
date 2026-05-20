import type {
  ActiveAgentRun,
  AgentReattachRequest,
  AgentRunRequest,
  AgentRunResponse,
} from "@vibe/host-protocol";

import { upsertRunningRun } from "../db";

import { launchAgent } from "./launcher";
import { RunController } from "./run-controller";
import { SdkRunController } from "./sdk-runner";
import type { RunSubscriber } from "./subscriber";

/**
 * Composition root for the host's agent runtime. Keeps a Map of active
 * controllers keyed by sessionId. Each controller owns the per-run
 * event loop, SQLite writes, and subscriber bus.
 *
 * Two implementations coexist behind a single contract
 * ({@link AgentRunControllerLike}):
 *  - {@link RunController} — legacy CLI runner. Spawns `claude -p`
 *    inside tmux, tails the NDJSON file. Default.
 *  - {@link SdkRunController} — new SDK runner. Calls `query()` in
 *    process and iterates the AsyncIterable directly. Enabled with
 *    `VIBE_AGENT_RUNTIME=sdk`.
 *
 * Phase C: every controller writes events to host SQLite as the source
 * of truth. Phase D adds the outbox relay that drains those events to
 * web's Postgres.
 */

export type AgentRunControllerLike = {
  readonly sessionId: string;
  readonly tmuxName: string;
  readonly startedAt: number;
  cancel(): void;
  subscribe(fromOffset: number, sub: RunSubscriber, signal: AbortSignal): void;
};

const controllers = new Map<string, AgentRunControllerLike>();

const AGENT_RUNTIME_ENV = "VIBE_AGENT_RUNTIME";
type AgentRuntime = "cli" | "sdk";

/**
 * SDK is the default (VIBE-178). To roll back to the legacy tmux+CLI
 * launcher on a host, set `VIBE_AGENT_RUNTIME=cli` in apps/host/.env.
 * The CLI path is still fully wired; once dogfooding confirms the SDK
 * runtime, the legacy modules can be deleted (Phase 4b).
 */
function resolveAgentRuntime(): AgentRuntime {
  const raw = process.env[AGENT_RUNTIME_ENV]?.trim().toLowerCase();
  return raw === "cli" ? "cli" : "sdk";
}

/**
 * Empty paths returned by the SDK launch path. The web reconciler /
 * cleanup tolerate missing paths (`unlink().catch(noop)` in
 * cleanup.ts), so synthetic values here don't crash callers that
 * weren't updated for the SDK runtime yet.
 *
 * SDK runs cannot be reattached after a host crash — reattach is a
 * CLI-only operation. This is documented in the VIBE-178 plan's risk
 * register.
 */
function sdkLaunchResponse(tmuxName: string): AgentRunResponse {
  return {
    tmuxName,
    ndjsonPath: "",
    errPath: "",
    exitPath: "",
    scriptPath: "",
    promptPath: "",
    mcpConfigPath: "",
    systemPromptPath: "",
  };
}

function deregister(sessionId: string): void {
  controllers.delete(sessionId);
}

export async function startAgentRun(
  spec: AgentRunRequest,
): Promise<AgentRunResponse> {
  if (controllers.has(spec.sessionId)) {
    throw new Error(`agent run already active for session ${spec.sessionId}`);
  }

  if (resolveAgentRuntime() === "sdk") {
    const controller = new SdkRunController({ spec, onFinished: deregister });
    upsertRunningRun({
      sessionId: spec.sessionId,
      tmuxName: controller.tmuxName,
      ndjsonOffset: 0,
    });
    controllers.set(spec.sessionId, controller);
    controller.start();
    return sdkLaunchResponse(controller.tmuxName);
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
 *
 * SDK runs cannot be reattached — the SDK runs in-process and dies with
 * the host. The web reconciler will eventually mark these as failed via
 * the catch-up path; here we just no-op so we don't synthesise a CLI
 * controller that would tail non-existent files.
 */
export function reattachAgentRun(req: AgentReattachRequest): void {
  if (controllers.has(req.sessionId)) return;
  if (req.tmuxName.startsWith("vibesdk-")) {
    console.warn(
      `[runtime] skipping reattach for SDK run ${req.sessionId} — SDK runs die with the host`,
    );
    return;
  }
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

export function getController(
  sessionId: string,
): AgentRunControllerLike | undefined {
  return controllers.get(sessionId);
}

export function listActiveAgentRuns(): ActiveAgentRun[] {
  return Array.from(controllers.values()).map((c) => ({
    sessionId: c.sessionId,
    tmuxName: c.tmuxName,
    startedAt: new Date(c.startedAt).toISOString(),
  }));
}
