import "server-only";

import type {
  ActiveAgentRun,
  AgentRuntimeId,
  CodingAgentRuntime,
} from "@vibe/host-protocol";

import { sdkRuntime } from "./sdk-runtime";

/**
 * In-process registry of coding-agent runtimes, keyed by runtime id.
 * `runAgent` resolves the runtime from a run's `runtime` field; the
 * session-scoped operations (stream / cancel / context usage) resolve it
 * by asking each runtime which one currently owns the session's run.
 *
 * Adding a runtime (e.g. the interactive CLI) is a single `register()`
 * call — no edits to the dispatcher or its callers.
 */

const runtimes = new Map<AgentRuntimeId, CodingAgentRuntime>();

function register(runtime: CodingAgentRuntime): void {
  runtimes.set(runtime.id, runtime);
}

register(sdkRuntime);

/** Resolve a runtime by id; absent id means the default "sdk". */
export function getRuntime(id: AgentRuntimeId | undefined): CodingAgentRuntime {
  const runtime = runtimes.get(id ?? "sdk");
  if (!runtime) {
    throw new Error(`no coding-agent runtime registered for "${id}"`);
  }
  return runtime;
}

/** The runtime currently owning an active run for the session, if any. */
export function runtimeForSession(
  sessionId: string,
): CodingAgentRuntime | undefined {
  for (const runtime of runtimes.values()) {
    if (runtime.isActive(sessionId)) return runtime;
  }
  return undefined;
}

/** Active runs across every registered runtime. */
export function listAllActiveRuns(): ActiveAgentRun[] {
  return Array.from(runtimes.values()).flatMap((runtime) =>
    runtime.listActive(),
  );
}
