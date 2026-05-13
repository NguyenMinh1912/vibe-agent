import { createCicdLogger } from "./log";
import { deriveFailureState, type FailureState } from "./failure-state";
import * as repo from "./repository";
import * as exec from "./step-executor";
import {
  markRemainingCancelled,
  recordStepResult,
  runStep,
  type StepLifecycleContext,
} from "./step-lifecycle";
import type { ParsedStep } from "./types";

const log = createCicdLogger("ci-cd-run");

/**
 * Owns one CI/CD run end-to-end on the host side.
 *
 * Per-step state machine:
 *  1. ensureWorktree → emit `run_started`.
 *  2. For each step in order:
 *     - If cancel was requested → emit a synthetic step_finished for
 *       remaining steps as `cancelled` and stop.
 *     - If a previous step failed without `continueOnError` → emit
 *       `step_finished` with status `skipped`.
 *     - Otherwise: emit `step_started`, spawn tmux, wait for exit,
 *       emit `step_finished` (via `step-lifecycle.runStep`).
 *  3. finalizeRun → emit `run_finished`.
 *  4. dispose() → wipe credential tempfiles.
 *
 * Errors thrown by git/tmux are caught and converted to a synthetic
 * `step_finished{failed, exitCode: 1}` so the run row always reaches
 * a terminal status.
 */

export type { ParsedStep };

export type CicdRunControllerInit = {
  runId: string;
  repoPath: string;
  baseBranch: string;
  workflowName: string;
  steps: ParsedStep[];
  onFinished: (runId: string) => void;
};

/**
 * Snapshot used by the reconciler to reattach to an in-flight run.
 * `activeStep` is the step that was running when the host went down.
 * The controller resumes the wait loop on its existing tmux session
 * (if alive) or emits a synthetic step_finished and proceeds.
 */
export type CicdRunControllerReattachSnapshot = {
  startedSteps: Map<string, repo.CicdStepStateRow>;
  worktreePath: string | null;
  activeStep: repo.CicdStepStateRow | undefined;
};

export class CicdRunController {
  readonly runId: string;
  readonly repoPath: string;
  readonly baseBranch: string;
  readonly workflowName: string;
  readonly steps: ReadonlyArray<ParsedStep>;
  readonly startedAt = Date.now();

  private worktreePath: string | null = null;
  private readonly failureState: FailureState = {
    firstFailureExitCode: null,
    allSucceeded: true,
  };
  private finished = false;
  private readonly abort = new AbortController();
  private readonly onFinished: (runId: string) => void;

  constructor(init: CicdRunControllerInit) {
    this.runId = init.runId;
    this.repoPath = init.repoPath;
    this.baseBranch = init.baseBranch;
    this.workflowName = init.workflowName;
    this.steps = init.steps;
    this.onFinished = init.onFinished;
  }

  /**
   * Fire-and-forget. Errors are caught and finalised as a failed run —
   * the caller does not need to await or handle rejection.
   */
  start(): void {
    log.info("start", {
      runId: this.runId,
      workflow: this.workflowName,
      steps: this.steps.length,
    });
    void this.run({ resumeFromIndex: 0, snapshot: undefined });
  }

  /**
   * Resume an in-flight run after a host restart. Picks up at the
   * earliest step that isn't terminal; if its tmux is alive we
   * re-wait, otherwise we emit a synthetic step_finished and march
   * on.
   */
  reattach(snapshot: CicdRunControllerReattachSnapshot): void {
    log.info("reattach", {
      runId: this.runId,
      worktreePath: snapshot.worktreePath,
      activeStepIndex: snapshot.activeStep?.stepIndex,
      activeStepRunId: snapshot.activeStep?.stepRunId,
    });
    this.worktreePath = snapshot.worktreePath;
    void this.resume(snapshot);
  }

  /**
   * Request cancel. The run loop observes the flag between steps;
   * any currently-running tmux is killed so the inner waitForExit
   * returns quickly with `exitCode=137`.
   */
  cancel(): void {
    log.info("cancel requested", { runId: this.runId });
    repo.requestCancel(this.runId);
    this.abort.abort();
    // The runtime keeps a Map<runId, controller> with the active
    // tmuxSessionName per step — but the controller is the canonical
    // owner of "what's running right now". The next tick of waitForExit
    // sees the abort signal and returns 137; if we also kill the tmux
    // session here the wait can return in ~250ms instead of 2s.
    void this.killActiveStep();
  }

  /**
   * Best-effort cleanup. Called by the runtime on terminal status
   * and on graceful shutdown. Idempotent.
   */
  async dispose(): Promise<void> {
    await exec.removeCredentialTempfiles(this.runId).catch(() => undefined);
  }

  // ---- Internals ----------------------------------------------------

  private lifecycleContext(): StepLifecycleContext {
    return {
      runId: this.runId,
      steps: this.steps,
      worktreePath: this.worktreePath!,
      abortSignal: this.abort.signal,
      failureState: this.failureState,
    };
  }

  private async run(opts: {
    resumeFromIndex: number;
    snapshot: CicdRunControllerReattachSnapshot | undefined;
  }): Promise<void> {
    try {
      if (!opts.snapshot) {
        await this.startWorktreeAndEmit();
      }
      if (!this.worktreePath) {
        // ensureCiCdWorktree failed and finalize already emitted.
        return;
      }

      const ctx = this.lifecycleContext();

      for (let i = opts.resumeFromIndex; i < this.steps.length; i++) {
        const step = this.steps[i];
        if (!step) continue;
        const stepState = await this.findStepStateByIndex(i);
        if (!stepState) {
          throw new Error(`step state for index ${i} not found`);
        }

        if (repo.isCancelRequested(this.runId)) {
          log.info("cancel observed mid-run, marking remaining cancelled", {
            runId: this.runId,
            fromIndex: i,
          });
          await markRemainingCancelled(ctx, i);
          break;
        }

        if (this.failureState.firstFailureExitCode != null) {
          log.info("skipping step after prior failure", {
            runId: this.runId,
            stepIndex: i,
            stepName: step.name,
            firstFailureExitCode: this.failureState.firstFailureExitCode,
          });
          repo.emitStepFinished({
            runId: this.runId,
            stepRunId: stepState.stepRunId,
            status: "skipped",
            exitCode: null,
            logOffset: stepState.logOffset,
            finishedAt: Date.now(),
          });
          continue;
        }

        await runStep(ctx, step, stepState);
      }

      if (repo.isCancelRequested(this.runId)) {
        // markRemainingCancelled already ran inside the loop.
        await this.finalize("cancelled", this.failureState.firstFailureExitCode);
        return;
      }

      const status = this.failureState.allSucceeded ? "success" : "failed";
      await this.finalize(status, this.failureState.firstFailureExitCode ?? 0);
    } catch (err) {
      log.error("orchestrator threw", err, { runId: this.runId });
      // Defensive: ensure the run reaches a terminal status even when
      // an unexpected throw escapes the per-step try/catch.
      await this.finalize(
        "failed",
        this.failureState.firstFailureExitCode ?? 1,
      ).catch(() => undefined);
    }
  }

  private async resume(
    snapshot: CicdRunControllerReattachSnapshot,
  ): Promise<void> {
    // Recompute the "previous failure" + "all succeeded" state from
    // the already-finished steps so the resumed loop honours
    // continueOnError correctly.
    const derived = deriveFailureState(
      snapshot.startedSteps.values(),
      this.steps,
    );
    this.failureState.firstFailureExitCode = derived.firstFailureExitCode;
    this.failureState.allSucceeded = derived.allSucceeded;

    // If the active step's tmux is still alive, re-wait on it before
    // continuing. Otherwise treat it as a crash and march on.
    const active = snapshot.activeStep;
    if (active && active.tmuxSessionName && active.logPath) {
      const stillRunning = await exec.tmuxSessionExists(active.tmuxSessionName);
      if (stillRunning) {
        try {
          const { exitCode, logOffset } = await exec.waitForExit(
            {
              stepRunId: active.stepRunId,
              tmuxSessionName: active.tmuxSessionName,
              logPath: active.logPath,
            },
            this.abort.signal,
          );
          const cancelled = repo.isCancelRequested(this.runId);
          recordStepResult(this.lifecycleContext(), {
            stepRunId: active.stepRunId,
            stepIndex: active.stepIndex,
            exitCode,
            logOffset,
            cancelled,
          });
        } catch (err) {
          log.error("reattach wait failed", err, {
            runId: this.runId,
            stepRunId: active.stepRunId,
            stepIndex: active.stepIndex,
          });
          repo.emitStepFinished({
            runId: this.runId,
            stepRunId: active.stepRunId,
            status: "failed",
            exitCode: 137,
            logOffset: active.logOffset,
            finishedAt: Date.now(),
          });
          this.failureState.allSucceeded = false;
          this.failureState.firstFailureExitCode ??= 137;
        }
      } else {
        // Tmux is gone but step was marked running — synthesise the
        // exit we never observed.
        repo.emitStepFinished({
          runId: this.runId,
          stepRunId: active.stepRunId,
          status: "failed",
          exitCode: 137,
          logOffset: active.logOffset,
          finishedAt: Date.now(),
        });
        this.failureState.allSucceeded = false;
        this.failureState.firstFailureExitCode ??= 137;
      }
    }

    const nextIndex = active ? active.stepIndex + 1 : 0;
    await this.run({ resumeFromIndex: nextIndex, snapshot });
  }

  private async startWorktreeAndEmit(): Promise<void> {
    try {
      log.info("ensuring worktree", {
        runId: this.runId,
        repoPath: this.repoPath,
        baseBranch: this.baseBranch,
      });
      const { worktreePath } = await exec.ensureCiCdWorktree({
        runId: this.runId,
        repoPath: this.repoPath,
        baseBranch: this.baseBranch,
      });
      this.worktreePath = worktreePath;
      log.info("worktree ready, emitting run_started", {
        runId: this.runId,
        worktreePath,
      });
      repo.emitRunStarted({
        runId: this.runId,
        worktreePath,
        startedAt: Date.now(),
      });
    } catch (err) {
      log.error("worktree setup failed", err, {
        runId: this.runId,
        repoPath: this.repoPath,
        baseBranch: this.baseBranch,
      });
      // Sweep step rows so the UI doesn't show "Waiting for step to
      // start…" forever for steps the controller never reached.
      // worktreePath stayed null, but markRemainingCancelled doesn't
      // need it.
      await markRemainingCancelled(
        {
          runId: this.runId,
          steps: this.steps,
          worktreePath: "",
          abortSignal: this.abort.signal,
          failureState: this.failureState,
        },
        0,
      );
      // Emit a synthetic run_finished{failed} so web's row reaches a
      // terminal status. We never emitted run_started so worktreePath
      // stays null on cicd_runs.
      await this.finalize("failed", 1).catch(() => undefined);
    }
  }

  private async killActiveStep(): Promise<void> {
    const steps = repo.getStepStates(this.runId);
    const active = steps.find((s) => s.status === "running");
    if (active?.tmuxSessionName) {
      await exec.killStep(active.tmuxSessionName).catch(() => undefined);
    }
  }

  private async findStepStateByIndex(
    index: number,
  ): Promise<repo.CicdStepStateRow | undefined> {
    const all = repo.getStepStates(this.runId);
    return all.find((s) => s.stepIndex === index);
  }

  private async finalize(
    status: "success" | "failed" | "cancelled",
    exitCode: number | null,
  ): Promise<void> {
    if (this.finished) return;
    this.finished = true;

    log.info("finalize starting", {
      runId: this.runId,
      status,
      exitCode,
      durationMs: Date.now() - this.startedAt,
    });

    let filesChanged = 0;
    let commitSha: string | null = null;
    if (this.worktreePath) {
      try {
        const result = await exec.finalizeRun({
          runId: this.runId,
          worktreePath: this.worktreePath,
          workflowName: this.workflowName,
          allStepsSucceeded: status === "success",
        });
        filesChanged = result.filesChanged;
        commitSha = result.commitSha;
        log.info("auto-commit complete", {
          runId: this.runId,
          filesChanged,
          commitSha,
        });
      } catch (err) {
        log.error("finalize (auto-commit) failed", err, {
          runId: this.runId,
          worktreePath: this.worktreePath,
        });
      }
    }

    try {
      repo.emitRunFinished({
        runId: this.runId,
        status,
        exitCode,
        filesChanged,
        commitSha,
        finishedAt: Date.now(),
      });
      log.info("run_finished emitted", {
        runId: this.runId,
        status,
        exitCode,
        filesChanged,
        commitSha,
      });
    } catch (err) {
      log.error("failed to emit run_finished", err, {
        runId: this.runId,
        status,
      });
    }

    await this.dispose();
    this.onFinished(this.runId);
  }
}
