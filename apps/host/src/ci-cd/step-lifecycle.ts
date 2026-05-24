import { createCicdLogger } from "./log";
import type { FailureState } from "./failure-state";
import * as repo from "./repository";
import { runStepWithRetry } from "./steps/retry";
import type { ParsedStep } from "./types";

const log = createCicdLogger("ci-cd-run");

/**
 * Per-step lifecycle, extracted from `CicdRunController` as free
 * functions so the orchestration loop and the test surface stay small.
 * Each function takes an explicit `StepLifecycleContext` rather than a
 * controller reference; the context bundles the controller's mutable
 * failure state plus the run identity.
 *
 * The spawn/wait dance lives in `./steps/retry.ts:runStepWithRetry` —
 * this module owns the *event* surface (emit step_started /
 * step_finished, update FailureState) so the wrapper can stay focused
 * on the retry/timeout mechanic.
 */

export type StepLifecycleContext = {
  runId: string;
  steps: ReadonlyArray<ParsedStep>;
  /** Set once `ensureCiCdWorktree` succeeds; required by `runStep`. */
  worktreePath: string;
  /** Aborts the inner `waitForExit` when the run is cancelled. */
  abortSignal: AbortSignal;
  /**
   * Mutable failure state shared across the run. `recordStepResult`
   * and `runStep` update this in place — same coupling that existed
   * between the original private methods via `this.*`.
   */
  failureState: FailureState;
};

export async function runStep(
  ctx: StepLifecycleContext,
  step: ParsedStep,
  stepState: repo.CicdStepStateRow,
): Promise<void> {
  log.info("step starting", {
    runId: ctx.runId,
    stepIndex: stepState.stepIndex,
    stepName: step.name,
    kind: step.kind,
    continueOnError: step.continueOnError,
    retry: step.retry,
    timeoutSeconds: step.timeoutSeconds,
  });

  let result: Awaited<ReturnType<typeof runStepWithRetry>>;
  try {
    result = await runStepWithRetry({
      runId: ctx.runId,
      stepRunId: stepState.stepRunId,
      worktreePath: ctx.worktreePath,
      step,
      parentAbort: ctx.abortSignal,
      onAttemptStarted: ({ processName, logPath, attempt }) => {
        log.info("step attempt spawned", {
          runId: ctx.runId,
          stepIndex: stepState.stepIndex,
          attempt,
          process: processName,
          log: logPath,
        });
        // Re-emit step_started for every attempt so the cicd_step_state
        // row's processName + logPath always reflect the live attempt.
        // The reconciler keys reattach off the latest processName.
        repo.emitStepStarted({
          runId: ctx.runId,
          stepRunId: stepState.stepRunId,
          processName,
          logPath,
          startedAt: Date.now(),
        });
      },
    });
  } catch (err) {
    log.error("step retry wrapper threw", err, {
      runId: ctx.runId,
      stepIndex: stepState.stepIndex,
      stepName: step.name,
    });
    repo.emitStepFinished({
      runId: ctx.runId,
      stepRunId: stepState.stepRunId,
      status: "failed",
      exitCode: 1,
      logOffset: 0,
      finishedAt: Date.now(),
      output: null,
    });
    ctx.failureState.allSucceeded = false;
    if (!step.continueOnError) ctx.failureState.firstFailureExitCode = 1;
    return;
  }

  const cancelled = repo.isCancelRequested(ctx.runId);
  log.info("step finished", {
    runId: ctx.runId,
    stepIndex: stepState.stepIndex,
    stepName: step.name,
    exitCode: result.exitCode,
    logBytes: result.logOffset,
    cancelled,
    finalAttempt: result.finalAttempt,
    totalAttempts: result.totalAttempts,
    timedOut: result.timedOut,
    hasOutput: result.output != null,
  });
  recordStepResult(ctx, {
    stepRunId: stepState.stepRunId,
    stepIndex: stepState.stepIndex,
    exitCode: result.exitCode,
    logOffset: result.logOffset,
    cancelled,
    output: result.output,
  });
}

export function recordStepResult(
  ctx: StepLifecycleContext,
  input: {
    stepRunId: string;
    stepIndex: number;
    exitCode: number;
    logOffset: number;
    cancelled: boolean;
    /** Structured payload from the strategy, forwarded to step_finished. */
    output?: Record<string, unknown>;
  },
): void {
  if (input.cancelled) {
    repo.emitStepFinished({
      runId: ctx.runId,
      stepRunId: input.stepRunId,
      status: "cancelled",
      exitCode: input.exitCode,
      logOffset: input.logOffset,
      finishedAt: Date.now(),
      output: input.output ?? null,
    });
    ctx.failureState.allSucceeded = false;
    return;
  }
  const ok = input.exitCode === 0;
  repo.emitStepFinished({
    runId: ctx.runId,
    stepRunId: input.stepRunId,
    status: ok ? "success" : "failed",
    exitCode: input.exitCode,
    logOffset: input.logOffset,
    finishedAt: Date.now(),
    output: input.output ?? null,
  });
  if (!ok) {
    ctx.failureState.allSucceeded = false;
    const parsed = ctx.steps[input.stepIndex];
    if (parsed && !parsed.continueOnError) {
      ctx.failureState.firstFailureExitCode = input.exitCode;
    }
  }
}

export async function markRemainingCancelled(
  ctx: StepLifecycleContext,
  fromIndex: number,
): Promise<void> {
  for (let i = fromIndex; i < ctx.steps.length; i++) {
    const all = repo.getStepStates(ctx.runId);
    const stepState = all.find((s) => s.stepIndex === i);
    if (!stepState) continue;
    if (stepState.status === "running" || stepState.status === "pending") {
      repo.emitStepFinished({
        runId: ctx.runId,
        stepRunId: stepState.stepRunId,
        status: "cancelled",
        exitCode: null,
        logOffset: stepState.logOffset,
        finishedAt: Date.now(),
        output: null,
      });
    }
  }
  ctx.failureState.allSucceeded = false;
}
