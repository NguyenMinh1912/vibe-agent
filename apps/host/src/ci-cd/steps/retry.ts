import { appendFile } from "node:fs/promises";

import type { CicdRetryPolicy } from "@vibe/host-protocol";

import { createCicdLogger } from "../log";
import * as exec from "../step-executor";
import type { ParsedStep } from "../types";

const log = createCicdLogger("ci-cd-step-retry");

const DEFAULT_POLICY: CicdRetryPolicy = { attempts: 1, backoffSeconds: 0 };

/**
 * Strategy-agnostic wrapper around `spawnStep + waitForExit` that
 * applies the step's retry policy and overall timeout. Returns the
 * *last* attempt's result. Idempotent w.r.t. cancel: a run-level
 * abort is observed both between attempts (loop break) and inside
 * `waitForExit` (returns 137).
 *
 * Lifecycle per attempt:
 *  1. Optional backoff + banner appended to the step logfile.
 *  2. `exec.spawnStep({ ..., attempt })` — strategy uses the
 *     attempt-suffixed process name and appends instead of truncates.
 *  3. Emit `step_started` via the supplied callback (the lifecycle
 *     module owns the event API).
 *  4. `exec.waitForExit(..., abort.signal)` — abort fires on run
 *     cancel OR step timeout.
 *  5. On exit 0 → done. On non-zero → loop unless this was the last
 *     attempt or we were cancelled.
 *
 * The composed AbortController exists *per call*; the caller's
 * `ctx.abortSignal` is bridged into it so a run-level cancel still
 * propagates without needing a strategy-specific kill.
 */
export type RetryRunInput = {
  runId: string;
  stepRunId: string;
  worktreePath: string;
  step: ParsedStep;
  parentAbort: AbortSignal;
  onAttemptStarted: (info: {
    attempt: number;
    processName: string;
    logPath: string;
  }) => void;
};

export type RetryRunResult = exec.WaitForExitResult & {
  /** 1-based attempt index of the final attempt that produced this result. */
  finalAttempt: number;
  totalAttempts: number;
  /** True if the overall step timeout fired before exit. */
  timedOut: boolean;
};

export async function runStepWithRetry(
  input: RetryRunInput,
): Promise<RetryRunResult> {
  const policy = normalisePolicy(input.step.retry);
  const overallTimeoutMs =
    input.step.timeoutSeconds != null
      ? input.step.timeoutSeconds * 1_000
      : null;

  // Compose: parent (run cancel) ∪ overall timeout → our local signal.
  const overallAbort = new AbortController();
  const onParent = () => overallAbort.abort();
  if (input.parentAbort.aborted) overallAbort.abort();
  else input.parentAbort.addEventListener("abort", onParent, { once: true });
  const timeoutHandle =
    overallTimeoutMs != null
      ? setTimeout(() => overallAbort.abort(), overallTimeoutMs)
      : null;

  let finalResult: exec.WaitForExitResult = {
    exitCode: 1,
    logOffset: 0,
  };
  let attemptIx = 0;
  let timedOut = false;

  try {
    for (attemptIx = 1; attemptIx <= policy.attempts; attemptIx++) {
      if (overallAbort.signal.aborted) {
        log.info("aborted before attempt", {
          runId: input.runId,
          stepRunId: input.stepRunId,
          nextAttempt: attemptIx,
        });
        finalResult = { exitCode: 137, logOffset: finalResult.logOffset };
        break;
      }

      if (attemptIx > 1) {
        const banner = `\n--- attempt ${attemptIx}/${policy.attempts} after ${policy.backoffSeconds}s backoff ---\n`;
        await appendBanner(banner, input.stepRunId);
        if (policy.backoffSeconds > 0) {
          const ok = await sleepCancellable(
            policy.backoffSeconds * 1_000,
            overallAbort.signal,
          );
          if (!ok) {
            finalResult = { exitCode: 137, logOffset: finalResult.logOffset };
            break;
          }
        }
      }

      const spawned = await exec.spawnStep({
        runId: input.runId,
        stepRunId: input.stepRunId,
        worktreePath: input.worktreePath,
        step: input.step,
        attempt: attemptIx,
      });
      input.onAttemptStarted({
        attempt: attemptIx,
        processName: spawned.processName,
        logPath: spawned.logPath,
      });

      const result = await exec.waitForExit(
        {
          stepRunId: input.stepRunId,
          processName: spawned.processName,
          logPath: spawned.logPath,
        },
        overallAbort.signal,
      );
      finalResult = result;

      if (result.exitCode === 0) {
        log.info("attempt succeeded", {
          runId: input.runId,
          stepRunId: input.stepRunId,
          attempt: attemptIx,
        });
        break;
      }
      if (input.parentAbort.aborted) {
        log.info("attempt cancelled by parent", {
          runId: input.runId,
          stepRunId: input.stepRunId,
          attempt: attemptIx,
        });
        break;
      }
      if (overallAbort.signal.aborted) {
        // Either parent or timeout; parent is checked above so this
        // branch is reached only via timeout.
        timedOut = overallTimeoutMs != null;
        log.info("attempt timed out", {
          runId: input.runId,
          stepRunId: input.stepRunId,
          attempt: attemptIx,
          timeoutSeconds: input.step.timeoutSeconds,
        });
        break;
      }
      // Non-zero exit, no cancel — fall through to next attempt.
      log.info("attempt failed, will retry", {
        runId: input.runId,
        stepRunId: input.stepRunId,
        attempt: attemptIx,
        attemptsRemaining: policy.attempts - attemptIx,
        exitCode: result.exitCode,
      });
    }
  } finally {
    if (timeoutHandle != null) clearTimeout(timeoutHandle);
    input.parentAbort.removeEventListener?.("abort", onParent);
  }

  return {
    ...finalResult,
    finalAttempt: Math.min(attemptIx, policy.attempts),
    totalAttempts: policy.attempts,
    timedOut,
  };
}

// ---- Internals ------------------------------------------------------

function normalisePolicy(
  policy: CicdRetryPolicy | undefined,
): CicdRetryPolicy {
  return policy ?? DEFAULT_POLICY;
}

async function appendBanner(text: string, stepRunId: string): Promise<void> {
  const { ciCdLogPath } = await import("../paths");
  try {
    await appendFile(ciCdLogPath(stepRunId), text, "utf-8");
  } catch (err) {
    log.warn("failed to append retry banner", {
      stepRunId,
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Promise-based sleep that resolves early (with `false`) when the
 * abort signal fires. Returns `true` when the full duration elapsed.
 */
function sleepCancellable(ms: number, signal: AbortSignal): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
