import type {
  CicdScriptStepInput,
  CicdSshStepInput,
  CicdStepStatus,
} from "@vibe/host-protocol";

import { createCicdLogger } from "./log";
import * as repo from "./repository";
import * as exec from "./step-executor";

const log = createCicdLogger("ci-cd-run");

/**
 * Owns one CI/CD run end-to-end on the host side. Replaces the
 * orchestration loop in `apps/web/src/server/ci-cd/run-orchestrator.ts`.
 *
 * Per-step state machine:
 *  1. ensureWorktree → emit `run_started`.
 *  2. For each step in order:
 *     - If cancel was requested → emit a synthetic step_finished for
 *       remaining steps as `cancelled` and stop.
 *     - If a previous step failed without `continueOnError` → emit
 *       `step_finished` with status `skipped`.
 *     - Otherwise: emit `step_started`, spawn tmux, wait for exit,
 *       emit `step_finished`.
 *  3. finalizeRun → emit `run_finished`.
 *  4. dispose() → wipe credential tempfiles.
 *
 * Errors thrown by git/tmux are caught and converted to a synthetic
 * `step_finished{failed, exitCode: 1}` so the run row always reaches
 * a terminal status — matches the legacy orchestrator's behaviour.
 */

export type ParsedStep = CicdScriptStepInput | CicdSshStepInput;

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

const CANCELLED_STATUSES: ReadonlySet<CicdStepStatus> = new Set([
  "cancelled",
  "skipped",
]);

export class CicdRunController {
  readonly runId: string;
  readonly repoPath: string;
  readonly baseBranch: string;
  readonly workflowName: string;
  readonly steps: ReadonlyArray<ParsedStep>;
  readonly startedAt = Date.now();

  private worktreePath: string | null = null;
  private firstFailureExitCode: number | null = null;
  private allSucceeded = true;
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
          await this.markRemainingCancelled(i);
          break;
        }

        if (this.firstFailureExitCode != null) {
          log.info("skipping step after prior failure", {
            runId: this.runId,
            stepIndex: i,
            stepName: step.name,
            firstFailureExitCode: this.firstFailureExitCode,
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

        await this.runStep(step, stepState);
      }

      if (repo.isCancelRequested(this.runId)) {
        // markRemainingCancelled already ran inside the loop.
        await this.finalize("cancelled", this.firstFailureExitCode);
        return;
      }

      const status = this.allSucceeded ? "success" : "failed";
      await this.finalize(status, this.firstFailureExitCode ?? 0);
    } catch (err) {
      log.error("orchestrator threw", err, { runId: this.runId });
      // Defensive: ensure the run reaches a terminal status even when
      // an unexpected throw escapes the per-step try/catch.
      await this.finalize("failed", this.firstFailureExitCode ?? 1).catch(
        () => undefined,
      );
    }
  }

  private async resume(
    snapshot: CicdRunControllerReattachSnapshot,
  ): Promise<void> {
    // Recompute the "previous failure" + "all succeeded" state from
    // the already-finished steps so the resumed loop honours
    // continueOnError correctly.
    for (const step of snapshot.startedSteps.values()) {
      if (step.status === "failed") {
        this.allSucceeded = false;
        const parsed = this.steps[step.stepIndex];
        if (parsed && !parsed.continueOnError && this.firstFailureExitCode == null) {
          this.firstFailureExitCode = step.exitCode ?? 1;
        }
      } else if (CANCELLED_STATUSES.has(step.status)) {
        this.allSucceeded = false;
      }
    }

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
          this.recordStepResult({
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
          this.allSucceeded = false;
          this.firstFailureExitCode ??= 137;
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
        this.allSucceeded = false;
        this.firstFailureExitCode ??= 137;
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
      await this.markRemainingCancelled(0);
      // Emit a synthetic run_finished{failed} so web's row reaches a
      // terminal status. We never emitted run_started so worktreePath
      // stays null on cicd_runs.
      await this.finalize("failed", 1).catch(() => undefined);
    }
  }

  private async runStep(
    step: ParsedStep,
    stepState: repo.CicdStepStateRow,
  ): Promise<void> {
    log.info("step starting", {
      runId: this.runId,
      stepIndex: stepState.stepIndex,
      stepName: step.name,
      kind: step.kind,
      continueOnError: step.continueOnError,
    });
    let spawned: exec.SpawnStepResult;
    try {
      spawned = await exec.spawnStep({
        runId: this.runId,
        stepRunId: stepState.stepRunId,
        worktreePath: this.worktreePath!,
        step,
      });
    } catch (err) {
      log.error("step spawn failed", err, {
        runId: this.runId,
        stepIndex: stepState.stepIndex,
        stepName: step.name,
      });
      repo.emitStepFinished({
        runId: this.runId,
        stepRunId: stepState.stepRunId,
        status: "failed",
        exitCode: 1,
        logOffset: 0,
        finishedAt: Date.now(),
      });
      this.allSucceeded = false;
      if (!step.continueOnError) this.firstFailureExitCode = 1;
      return;
    }

    log.info("step spawned", {
      runId: this.runId,
      stepIndex: stepState.stepIndex,
      tmux: spawned.tmuxSessionName,
      log: spawned.logPath,
    });
    repo.emitStepStarted({
      runId: this.runId,
      stepRunId: stepState.stepRunId,
      tmuxSessionName: spawned.tmuxSessionName,
      logPath: spawned.logPath,
      startedAt: Date.now(),
    });

    let waitResult: exec.WaitForExitResult;
    try {
      waitResult = await exec.waitForExit(
        {
          stepRunId: stepState.stepRunId,
          tmuxSessionName: spawned.tmuxSessionName,
          logPath: spawned.logPath,
        },
        this.abort.signal,
      );
    } catch (err) {
      log.error("step wait failed", err, {
        runId: this.runId,
        stepIndex: stepState.stepIndex,
      });
      repo.emitStepFinished({
        runId: this.runId,
        stepRunId: stepState.stepRunId,
        status: "failed",
        exitCode: 1,
        logOffset: 0,
        finishedAt: Date.now(),
      });
      this.allSucceeded = false;
      if (!step.continueOnError) this.firstFailureExitCode = 1;
      return;
    }

    const cancelled = repo.isCancelRequested(this.runId);
    log.info("step finished", {
      runId: this.runId,
      stepIndex: stepState.stepIndex,
      stepName: step.name,
      exitCode: waitResult.exitCode,
      logBytes: waitResult.logOffset,
      cancelled,
    });
    this.recordStepResult({
      stepRunId: stepState.stepRunId,
      stepIndex: stepState.stepIndex,
      exitCode: waitResult.exitCode,
      logOffset: waitResult.logOffset,
      cancelled,
    });
  }

  private recordStepResult(input: {
    stepRunId: string;
    stepIndex: number;
    exitCode: number;
    logOffset: number;
    cancelled: boolean;
  }): void {
    if (input.cancelled) {
      repo.emitStepFinished({
        runId: this.runId,
        stepRunId: input.stepRunId,
        status: "cancelled",
        exitCode: input.exitCode,
        logOffset: input.logOffset,
        finishedAt: Date.now(),
      });
      this.allSucceeded = false;
      return;
    }
    const ok = input.exitCode === 0;
    repo.emitStepFinished({
      runId: this.runId,
      stepRunId: input.stepRunId,
      status: ok ? "success" : "failed",
      exitCode: input.exitCode,
      logOffset: input.logOffset,
      finishedAt: Date.now(),
    });
    if (!ok) {
      this.allSucceeded = false;
      const parsed = this.steps[input.stepIndex];
      if (parsed && !parsed.continueOnError) {
        this.firstFailureExitCode = input.exitCode;
      }
    }
  }

  private async markRemainingCancelled(fromIndex: number): Promise<void> {
    for (let i = fromIndex; i < this.steps.length; i++) {
      const stepState = await this.findStepStateByIndex(i);
      if (!stepState) continue;
      if (
        stepState.status === "running" ||
        stepState.status === "pending"
      ) {
        repo.emitStepFinished({
          runId: this.runId,
          stepRunId: stepState.stepRunId,
          status: "cancelled",
          exitCode: null,
          logOffset: stepState.logOffset,
          finishedAt: Date.now(),
        });
      }
    }
    this.allSucceeded = false;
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
