import type { CicdStepInput } from "@vibe/host-protocol";

/**
 * Strategy contract for executing a CI/CD step. One file per kind under
 * `apps/host/src/ci-cd/steps/<kind>.ts`, registered in `./index.ts`.
 *
 * Today every strategy ultimately calls `processHost.start()` and is
 * waited / killed via the unified `ProcessHost` handle, so the strategy
 * surface is intentionally narrow: just `start`. Wait & kill stay as
 * strategy-agnostic helpers keyed by `processName` (see `process-step`).
 *
 * Future non-spawning strategies (http, condition, agent) will register
 * a synthetic handle with `ProcessHost` from inside their `start`, so
 * the same wait/kill plumbing keeps working without leaking strategy
 * details into the run controller.
 */

export type StepKind = CicdStepInput["kind"];

export type StepStartInput<K extends StepKind = StepKind> = {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: Extract<CicdStepInput, { kind: K }>;
  /**
   * 1-based attempt number for the retry wrapper. Default 1. Strategies
   * use this to (a) suffix the `processName` so the registry doesn't
   * collide and (b) append to the logfile instead of truncating on
   * retries. Most strategies just forward it to `ciCdProcessName()` and
   * pass `truncateLog: attempt === 1` to `processHost.start`.
   */
  attempt?: number;
};

export type StepStartOutput = {
  /** Stable correlation id passed to `waitForExit` / `killStep` later. */
  processName: string;
  /** Absolute path the step's stdout/stderr is being appended to. */
  logPath: string;
};

export interface StepStrategy<K extends StepKind = StepKind> {
  readonly kind: K;
  start(input: StepStartInput<K>): Promise<StepStartOutput>;
}
