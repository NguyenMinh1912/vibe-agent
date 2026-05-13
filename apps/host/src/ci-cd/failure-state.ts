import type { CicdStepStatus } from "@vibe/host-protocol";

import type { CicdStepStateRow } from "./repository";
import type { ParsedStep } from "./types";

/**
 * Pure helper: derive `firstFailureExitCode` / `allSucceeded` from a
 * set of already-finished step rows. Used by the controller's
 * reattach path (after a host restart, we need to recreate the
 * mid-run failure state before continuing) and is safe to call from
 * the reconciler when it needs to decide whether the run ought to
 * fail or succeed without holding live controller state.
 *
 * Mirrors the loop that previously lived inline in
 * `CicdRunController.resume()` — same semantics, no side effects.
 */
export const CANCELLED_STATUSES: ReadonlySet<CicdStepStatus> = new Set([
  "cancelled",
  "skipped",
]);

export type FailureState = {
  firstFailureExitCode: number | null;
  allSucceeded: boolean;
};

export function deriveFailureState(
  startedSteps: Iterable<CicdStepStateRow>,
  steps: ReadonlyArray<ParsedStep>,
): FailureState {
  let firstFailureExitCode: number | null = null;
  let allSucceeded = true;
  for (const step of startedSteps) {
    if (step.status === "failed") {
      allSucceeded = false;
      const parsed = steps[step.stepIndex];
      if (
        parsed &&
        !parsed.continueOnError &&
        firstFailureExitCode == null
      ) {
        firstFailureExitCode = step.exitCode ?? 1;
      }
    } else if (CANCELLED_STATUSES.has(step.status)) {
      allSucceeded = false;
    }
  }
  return { firstFailureExitCode, allSucceeded };
}
