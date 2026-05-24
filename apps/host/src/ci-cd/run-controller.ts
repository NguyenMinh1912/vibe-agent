import type { CicdPostStepInput } from "@vibe/host-protocol";

import { createCicdLogger } from "./log";
import { deriveFailureState, type FailureState } from "./failure-state";
import { runPostPhase } from "./post-phase";
import * as repo from "./repository";
import { scheduleDag, type DagNode, type DagNodeOutcome } from "./scheduler/dag";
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
 * Orchestration model: a DAG scheduler walks the topology declared by
 * each step's `dependsOn`, dispatching up to `MAX_PARALLEL` ready
 * nodes concurrently. Single-list workflows are a degenerate DAG with
 * implicit `dependsOn: [previousStep]` filled in by the web's spec
 * resolver, so they keep executing sequentially.
 *
 * Lifecycle:
 *  1. ensureWorktree → emit `run_started` (skipped on reattach).
 *  2. scheduleDag(steps) — see `./scheduler/dag.ts`. Per node:
 *     - Pre-finished step (reattach): the runNode callback returns its
 *       recorded outcome immediately; no spawn, no extra events.
 *     - Active step whose process is alive (reattach): wait for exit
 *       on the saved processName; record the result.
 *     - Active step whose process is gone (reattach): synthesise a
 *       failed step_finished and march on.
 *     - Fresh step: `step-lifecycle.runStep` handles spawn + wait +
 *       retry + emit.
 *  3. finalizeRun → emit `run_finished`.
 *  4. dispose() → wipe credential tempfiles.
 *
 * Errors thrown inside `runNode` are caught by the scheduler and
 * treated as a `failed` outcome, so the run always reaches a terminal
 * state.
 */

export type { ParsedStep };

/**
 * Default per-run concurrency cap. Sequential workflows are unaffected
 * (their DAG is a chain). Parallel workflows can have at most this
 * many nodes in-flight at once. Bump per-workflow via a future spec
 * field if needed.
 */
const MAX_PARALLEL = 4;

export type CicdRunControllerInit = {
  runId: string;
  repoPath: string;
  baseBranch: string;
  workflowName: string;
  steps: ParsedStep[];
  /** Sequential always-run hooks scheduled after the main DAG. */
  postSteps?: ReadonlyArray<CicdPostStepInput>;
  onFinished: (runId: string) => void;
};

/**
 * Snapshot used by the reconciler to reattach to an in-flight run.
 * `activeStep` is the step that was running when the host went down.
 * The DAG scheduler resumes by treating already-terminal steps as
 * pre-finished and re-attaches to or synthesises the active step's
 * exit before draining the rest of the DAG.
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
  readonly postSteps: ReadonlyArray<CicdPostStepInput>;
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
    this.postSteps = init.postSteps ?? [];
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
    void this.runDag({ snapshot: undefined });
  }

  /**
   * Resume an in-flight run after a host restart. The DAG scheduler
   * sees pre-finished steps as already-terminal (via the snapshot) and
   * picks up where we left off.
   */
  reattach(snapshot: CicdRunControllerReattachSnapshot): void {
    log.info("reattach", {
      runId: this.runId,
      worktreePath: snapshot.worktreePath,
      activeStepIndex: snapshot.activeStep?.stepIndex,
      activeStepRunId: snapshot.activeStep?.stepRunId,
    });
    this.worktreePath = snapshot.worktreePath;
    void this.runDag({ snapshot });
  }

  /**
   * Request cancel. The DAG scheduler observes the flag, sweeps every
   * pending node to `cancelled`, and signals the active steps' process
   * via the shared AbortController so their `waitForExit` returns
   * quickly with `exitCode=137`.
   */
  cancel(): void {
    log.info("cancel requested", { runId: this.runId });
    repo.requestCancel(this.runId);
    this.abort.abort();
    void this.killActiveSteps();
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

  private async runDag(opts: {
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

      if (opts.snapshot) {
        // Restore failure state from the pre-finished steps so
        // continueOnError + firstFailure remain correct mid-run.
        const derived = deriveFailureState(
          opts.snapshot.startedSteps.values(),
          this.steps,
        );
        this.failureState.firstFailureExitCode = derived.firstFailureExitCode;
        this.failureState.allSucceeded = derived.allSucceeded;
      }

      const ctx = this.lifecycleContext();
      const dagNodes: DagNode[] = this.steps.map((step, ix) => ({
        id: step.id,
        index: ix,
        step,
      }));

      await scheduleDag({
        nodes: dagNodes,
        maxParallel: MAX_PARALLEL,
        parentAbort: this.abort.signal,
        runNode: async (node) => this.runOrReattachNode(node, opts.snapshot),
        markSkipped: (node, outcome, reason) => {
          this.emitSyntheticSkip(node, outcome, reason);
        },
      });

      const mainStatus: "success" | "failed" | "cancelled" = repo
        .isCancelRequested(this.runId)
        ? "cancelled"
        : this.failureState.allSucceeded
          ? "success"
          : "failed";

      // Post phase runs regardless of the main outcome (subject to
      // per-step `when` filtering). Failures don't change the run's
      // terminal status — that's already pinned to `mainStatus`.
      if (this.worktreePath && this.postSteps.length > 0) {
        await runPostPhase({
          runId: this.runId,
          worktreePath: this.worktreePath,
          postSteps: this.postSteps,
          mainOutcome: mainStatus,
          parentAbort: this.abort.signal,
        }).catch((err) => {
          log.error("post phase threw", err, { runId: this.runId });
        });
      }

      if (mainStatus === "cancelled") {
        await this.finalize(
          "cancelled",
          this.failureState.firstFailureExitCode,
        );
        return;
      }
      await this.finalize(
        mainStatus,
        this.failureState.firstFailureExitCode ?? 0,
      );
    } catch (err) {
      log.error("orchestrator threw", err, { runId: this.runId });
      await this.finalize(
        "failed",
        this.failureState.firstFailureExitCode ?? 1,
      ).catch(() => undefined);
    }
  }

  private async runOrReattachNode(
    node: DagNode,
    snapshot: CicdRunControllerReattachSnapshot | undefined,
  ): Promise<DagNodeOutcome> {
    const stepState = await this.findStepStateByIndex(node.index);
    if (!stepState) {
      log.error("step state not found", undefined, {
        runId: this.runId,
        stepIndex: node.index,
      });
      return "failed";
    }

    // Pre-finished (reattach): the row is already terminal. Return its
    // outcome without doing more work — the scheduler propagates as
    // usual.
    if (snapshot && isTerminal(stepState.status)) {
      return mapStatusToOutcome(stepState.status);
    }

    // Active step on reattach: try to wait on its existing process.
    if (
      snapshot &&
      stepState.status === "running" &&
      stepState.processName &&
      stepState.logPath
    ) {
      const stillRunning = await exec.stepProcessExists(stepState.processName);
      if (stillRunning) {
        try {
          const { exitCode, logOffset, output } = await exec.waitForExit(
            {
              stepRunId: stepState.stepRunId,
              processName: stepState.processName,
              logPath: stepState.logPath,
            },
            this.abort.signal,
          );
          const cancelled = repo.isCancelRequested(this.runId);
          recordStepResult(this.lifecycleContext(), {
            stepRunId: stepState.stepRunId,
            stepIndex: stepState.stepIndex,
            exitCode,
            logOffset,
            cancelled,
            output,
          });
          if (cancelled) return "cancelled";
          return exitCode === 0 ? "success" : "failed";
        } catch (err) {
          log.error("reattach wait failed", err, {
            runId: this.runId,
            stepRunId: stepState.stepRunId,
            stepIndex: stepState.stepIndex,
          });
          repo.emitStepFinished({
            runId: this.runId,
            stepRunId: stepState.stepRunId,
            status: "failed",
            exitCode: 137,
            logOffset: stepState.logOffset,
            finishedAt: Date.now(),
            output: null,
          });
          this.failureState.allSucceeded = false;
          this.failureState.firstFailureExitCode ??= 137;
          return "failed";
        }
      }
      // Process is gone — synthesise the exit we never observed.
      repo.emitStepFinished({
        runId: this.runId,
        stepRunId: stepState.stepRunId,
        status: "failed",
        exitCode: 137,
        logOffset: stepState.logOffset,
        finishedAt: Date.now(),
        output: null,
      });
      this.failureState.allSucceeded = false;
      this.failureState.firstFailureExitCode ??= 137;
      return "failed";
    }

    // Fresh step (or pending on reattach): run via the normal lifecycle.
    await runStep(this.lifecycleContext(), node.step, stepState);
    const refreshed = await this.findStepStateByIndex(node.index);
    return mapStatusToOutcome(refreshed?.status ?? "failed");
  }

  private emitSyntheticSkip(
    node: DagNode,
    outcome: "skipped" | "cancelled",
    reason: string,
  ): void {
    log.info("synthetic skip", {
      runId: this.runId,
      stepIndex: node.index,
      stepId: node.id,
      outcome,
      reason,
    });
    void this.findStepStateByIndex(node.index).then((stepState) => {
      if (!stepState) return;
      if (isTerminal(stepState.status)) return;
      repo.emitStepFinished({
        runId: this.runId,
        stepRunId: stepState.stepRunId,
        status: outcome,
        exitCode: null,
        logOffset: stepState.logOffset,
        finishedAt: Date.now(),
        output: null,
      });
    });
    // Both skipped and cancelled count as non-success — they prevent
    // the run from reaching the "success" terminal status. Mirrors
    // `recordStepResult` in step-lifecycle for the in-loop cancel path.
    this.failureState.allSucceeded = false;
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
      await this.finalize("failed", 1).catch(() => undefined);
    }
  }

  private async killActiveSteps(): Promise<void> {
    const steps = repo.getStepStates(this.runId);
    for (const s of steps) {
      if (s.status === "running" && s.processName) {
        await exec.killStep(s.processName).catch(() => undefined);
      }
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

// ---- Helpers --------------------------------------------------------

function isTerminal(status: string): boolean {
  return (
    status === "success" ||
    status === "failed" ||
    status === "skipped" ||
    status === "cancelled"
  );
}

function mapStatusToOutcome(status: string): DagNodeOutcome {
  switch (status) {
    case "success":
      return "success";
    case "skipped":
      return "skipped";
    case "cancelled":
      return "cancelled";
    default:
      return "failed";
  }
}
