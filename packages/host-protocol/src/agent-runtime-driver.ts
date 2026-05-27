import type { AgentRuntimeId } from "./schemas/agent";
import type {
  ActiveAgentRun,
  AgentRunChunk,
  AgentRunRequest,
  AgentRunResponse,
} from "./schemas/agent-runtime";

/**
 * The internal contract every coding-agent runtime implements (SDK, the
 * interactive CLI, or a future agent). The runtime *registry* dispatches
 * lifecycle calls to the implementation matching a run's `runtime` id.
 *
 * This is a behavioral interface, not a wire schema — but it lives in
 * `@vibe/host-protocol` so the in-process (apps/web) and host (apps/host)
 * sides share one contract. It is intentionally SDK-free: context usage is
 * returned opaquely (`unknown`) and cast at the read site, exactly as the
 * `AgentContextUsageResponse` wire envelope already does.
 */

export type RuntimeCapabilities = {
  /** Exposes a live `/context` usage breakdown (SDK: yes; PTY CLI: no). */
  contextUsage: boolean;
  /** Accepts additional user turns after the first (CLI multi-turn PTY). */
  interactiveInput: boolean;
  /** Can resume a prior native session id. */
  resume: boolean;
};

export interface CodingAgentRuntime {
  readonly id: AgentRuntimeId;
  readonly capabilities: RuntimeCapabilities;

  /** Begin a run. The registry only calls this on the runtime whose id matches `spec.runtime`. */
  start(spec: AgentRunRequest): Promise<AgentRunResponse>;

  /** Yield event chunks then a terminal run_status chunk for a single run. */
  stream(
    sessionId: string,
    signal: AbortSignal,
  ): AsyncGenerator<AgentRunChunk, void, unknown>;

  /** Cancel / interrupt the active run. No-op when none is active. */
  cancel(sessionId: string): Promise<void>;

  /** Whether this runtime currently owns an active run for the session. */
  isActive(sessionId: string): boolean;

  /** Active runs owned by this runtime. */
  listActive(): ActiveAgentRun[];

  /**
   * Raw runtime-specific context usage, or null when unavailable / not
   * supported. Callers cast to the concrete shape at the read site.
   */
  getContextUsage(sessionId: string): Promise<unknown | null>;
}
