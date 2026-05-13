import { stat } from "node:fs/promises";

import { createCicdLogger } from "./log";
import * as repo from "./repository";
import * as exec from "./step-executor";

const log = createCicdLogger("ci-cd-reconciler");

/**
 * Boot-time reattach for runs the host left mid-flight. Runs *before*
 * the outbox relay and the agent-client start serving so we don't race
 * fresh RPCs against the catch-up emit.
 *
 * Strategy for each non-terminal run:
 *  - If `cicd_run_state.status` is `pending`: we never even emitted
 *    run_started. Finalise with `run_finished{failed}` so web doesn't
 *    sit on a pending row forever.
 *  - If there's no `running` step but the run is `running`: the loop
 *    crashed between steps. Finalise with `run_finished{failed}`.
 *  - If there's a `running` step:
 *      • tmux session still alive → re-wait on it, emit step_finished
 *        with the observed exit. If it was the *last* step, also
 *        finalize (auto-commit + run_finished); otherwise mark
 *        remaining steps `cancelled` (we lost the SSH credentials on
 *        restart so the loop can't continue) and emit
 *        `run_finished{failed}`.
 *      • tmux session gone → synthesise
 *        `step_finished{failed, exitCode:137}` (matches the legacy
 *        2-second-grace branch in step-executor) and finalize as
 *        failed.
 *
 * Also sweeps `/tmp/vibe-ci-keys/` for any orphan run dirs not present
 * in `cicd_run_state` (a crashed run + a worktree-removal race could
 * leave keys behind).
 */
export async function reconcileCicdRuns(): Promise<void> {
  const active = repo.loadActiveRuns();
  log.info("boot reconcile", { activeRuns: active.length });
  for (const run of active) {
    try {
      await reattachOne(run);
    } catch (err) {
      log.error("reattach failed", err, {
        runId: run.runId,
        status: run.status,
      });
      // Best-effort: even if reattach throws we mark the run terminal
      // so web doesn't see a stuck row.
      try {
        repo.emitRunFinished({
          runId: run.runId,
          status: "failed",
          exitCode: null,
          filesChanged: 0,
          commitSha: null,
          finishedAt: Date.now(),
        });
      } catch {
        // already-terminal or db gone — nothing left to do
      }
    }
  }

  await sweepOrphanCredentialDirs();
  log.info("boot reconcile complete");
}

async function reattachOne(
  run: repo.CicdRunStateRow & { steps: repo.CicdStepStateRow[] },
): Promise<void> {
  log.info("reattach", {
    runId: run.runId,
    status: run.status,
    steps: run.steps.length,
    worktreePath: run.worktreePath,
  });
  if (run.status === "pending") {
    // Step rows were inserted at startRun but never transitioned. Mark
    // them cancelled so the UI doesn't sit on "Waiting for step to
    // start…" placeholders after we finalise the run as failed.
    log.info("reattach: pending run with no run_started, finalising failed", {
      runId: run.runId,
    });
    sweepPendingSteps(run);
    repo.emitRunFinished({
      runId: run.runId,
      status: "failed",
      exitCode: null,
      filesChanged: 0,
      commitSha: null,
      finishedAt: Date.now(),
    });
    return;
  }

  const activeStep = run.steps.find((s) => s.status === "running");
  if (!activeStep) {
    sweepPendingSteps(run);
    repo.emitRunFinished({
      runId: run.runId,
      status: "failed",
      exitCode: null,
      filesChanged: 0,
      commitSha: null,
      finishedAt: Date.now(),
    });
    return;
  }

  const tmuxAlive =
    activeStep.tmuxSessionName != null &&
    (await exec.tmuxSessionExists(activeStep.tmuxSessionName));

  if (!tmuxAlive) {
    // Synthesise the exit we never saw.
    const logOffset = activeStep.logPath
      ? await fileSize(activeStep.logPath)
      : activeStep.logOffset;
    repo.emitStepFinished({
      runId: run.runId,
      stepRunId: activeStep.stepRunId,
      status: "failed",
      exitCode: 137,
      logOffset,
      finishedAt: Date.now(),
    });
    await cancelRemaining(run, activeStep.stepIndex);
    await finalizeFailed(run, 137);
    return;
  }

  // Tmux is alive — wait it out.
  log.info("reattach: live step, re-waiting on tmux", {
    runId: run.runId,
    stepRunId: activeStep.stepRunId,
    tmux: activeStep.tmuxSessionName,
  });
  let exitCode: number;
  let logOffset: number;
  try {
    const result = await exec.waitForExit({
      stepRunId: activeStep.stepRunId,
      tmuxSessionName: activeStep.tmuxSessionName!,
      logPath: activeStep.logPath ?? "",
    });
    exitCode = result.exitCode;
    logOffset = result.logOffset;
  } catch (err) {
    log.warn("re-wait failed, synthesising 137", {
      runId: run.runId,
      stepRunId: activeStep.stepRunId,
      err: err instanceof Error ? err.message : String(err),
    });
    exitCode = 137;
    logOffset = activeStep.logPath
      ? await fileSize(activeStep.logPath)
      : activeStep.logOffset;
  }

  const stepStatus = exitCode === 0 ? "success" : "failed";
  repo.emitStepFinished({
    runId: run.runId,
    stepRunId: activeStep.stepRunId,
    status: stepStatus,
    exitCode,
    logOffset,
    finishedAt: Date.now(),
  });

  const remaining = run.steps.filter(
    (s) => s.stepIndex > activeStep.stepIndex && s.status === "pending",
  );

  if (remaining.length === 0) {
    // This was the last step — try the auto-commit + finalize cleanly.
    if (stepStatus === "success" && run.worktreePath) {
      let filesChanged = 0;
      let commitSha: string | null = null;
      try {
        const finalize = await exec.finalizeRun({
          runId: run.runId,
          worktreePath: run.worktreePath,
          workflowName: run.workflowName,
          allStepsSucceeded: true,
        });
        filesChanged = finalize.filesChanged;
        commitSha = finalize.commitSha;
      } catch (err) {
        log.warn("auto-commit failed during reattach", {
          runId: run.runId,
          err: err instanceof Error ? err.message : String(err),
        });
      }
      repo.emitRunFinished({
        runId: run.runId,
        status: "success",
        exitCode: 0,
        filesChanged,
        commitSha,
        finishedAt: Date.now(),
      });
    } else {
      await finalizeFailed(run, exitCode);
    }
    return;
  }

  // We can't continue the remaining steps because we lost the SSH
  // credentials on restart. Mark them cancelled and fail the run.
  await cancelRemaining(run, activeStep.stepIndex);
  await finalizeFailed(run, stepStatus === "success" ? null : exitCode);
}

function sweepPendingSteps(
  run: repo.CicdRunStateRow & { steps: repo.CicdStepStateRow[] },
): void {
  for (const step of run.steps) {
    if (step.status !== "pending" && step.status !== "running") continue;
    repo.emitStepFinished({
      runId: run.runId,
      stepRunId: step.stepRunId,
      status: "cancelled",
      exitCode: null,
      logOffset: step.logOffset,
      finishedAt: Date.now(),
    });
  }
}

async function cancelRemaining(
  run: repo.CicdRunStateRow & { steps: repo.CicdStepStateRow[] },
  fromIndexExclusive: number,
): Promise<void> {
  for (const step of run.steps) {
    if (step.stepIndex <= fromIndexExclusive) continue;
    if (step.status !== "pending") continue;
    repo.emitStepFinished({
      runId: run.runId,
      stepRunId: step.stepRunId,
      status: "cancelled",
      exitCode: null,
      logOffset: step.logOffset,
      finishedAt: Date.now(),
    });
  }
}

async function finalizeFailed(
  run: repo.CicdRunStateRow,
  exitCode: number | null,
): Promise<void> {
  repo.emitRunFinished({
    runId: run.runId,
    status: "failed",
    exitCode,
    filesChanged: 0,
    commitSha: null,
    finishedAt: Date.now(),
  });
}

async function sweepOrphanCredentialDirs(): Promise<void> {
  try {
    const known = new Set(repo.listAllRunIds());
    await exec.sweepCredentialTempfiles(known);
  } catch (err) {
    log.warn("credential sweep failed", {
      err: err instanceof Error ? err.message : String(err),
    });
  }
}

async function fileSize(p: string): Promise<number> {
  try {
    const s = await stat(p);
    return s.size;
  } catch {
    return 0;
  }
}
