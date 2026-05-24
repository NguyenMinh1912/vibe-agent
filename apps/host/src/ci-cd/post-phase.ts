import type { CicdPostStepInput, CicdPostWhen } from "@vibe/host-protocol";

import { createCicdLogger } from "./log";
import * as repo from "./repository";
import { runStepWithRetry } from "./steps/retry";
import type { ParsedStep } from "./types";

const log = createCicdLogger("ci-cd-post");

/**
 * Run a workflow's post phase. Post steps are always sequential — no
 * DAG, no parallelism — and filtered by `when` against the main
 * phase's overall outcome. Failures here are logged and emitted but
 * do NOT change the run's terminal status (the main-phase outcome
 * already decided it).
 */
export async function runPostPhase(input: {
  runId: string;
  worktreePath: string;
  postSteps: ReadonlyArray<CicdPostStepInput>;
  mainOutcome: "success" | "failed" | "cancelled";
  parentAbort: AbortSignal;
}): Promise<void> {
  if (input.postSteps.length === 0) return;
  log.info("post phase starting", {
    runId: input.runId,
    count: input.postSteps.length,
    mainOutcome: input.mainOutcome,
  });

  for (const post of input.postSteps) {
    const states = repo.getStepStates(input.runId);
    const stepState = states.find((s) => s.stepRunId === post.stepRunId);
    if (!stepState) {
      log.warn("post step state not found", {
        runId: input.runId,
        stepRunId: post.stepRunId,
      });
      continue;
    }

    // `when` filter — skip if the run's main-phase outcome doesn't
    // match, emitting a `skipped` event so the UI shows the row in
    // its terminal state instead of "pending forever".
    if (!shouldRun(post.when, input.mainOutcome)) {
      log.info("post step filtered by when", {
        runId: input.runId,
        stepRunId: post.stepRunId,
        when: post.when,
        mainOutcome: input.mainOutcome,
      });
      repo.emitStepFinished({
        runId: input.runId,
        stepRunId: post.stepRunId,
        status: "skipped",
        exitCode: null,
        logOffset: stepState.logOffset,
        finishedAt: Date.now(),
        output: { skippedBy: "post-when", when: post.when, mainOutcome: input.mainOutcome },
      });
      continue;
    }

    // Run via the retry wrapper. Post steps are structurally
    // compatible with the strategy contract (script/ssh/agent/http);
    // the extra `when` field is just ignored by the strategy.
    const fakeStep = post as unknown as ParsedStep;
    let result;
    try {
      result = await runStepWithRetry({
        runId: input.runId,
        stepRunId: post.stepRunId,
        worktreePath: input.worktreePath,
        step: fakeStep,
        parentAbort: input.parentAbort,
        onAttemptStarted: ({ processName, logPath }) => {
          repo.emitStepStarted({
            runId: input.runId,
            stepRunId: post.stepRunId,
            processName,
            logPath,
            startedAt: Date.now(),
          });
        },
      });
    } catch (err) {
      log.error("post step retry wrapper threw", err, {
        runId: input.runId,
        stepRunId: post.stepRunId,
      });
      repo.emitStepFinished({
        runId: input.runId,
        stepRunId: post.stepRunId,
        status: "failed",
        exitCode: 1,
        logOffset: stepState.logOffset,
        finishedAt: Date.now(),
        output: null,
      });
      continue;
    }

    const cancelled = repo.isCancelRequested(input.runId);
    const status =
      cancelled
        ? "cancelled"
        : result.exitCode === 0
          ? "success"
          : "failed";
    repo.emitStepFinished({
      runId: input.runId,
      stepRunId: post.stepRunId,
      status,
      exitCode: result.exitCode,
      logOffset: result.logOffset,
      finishedAt: Date.now(),
      output: result.output ?? null,
    });
    log.info("post step finished", {
      runId: input.runId,
      stepRunId: post.stepRunId,
      status,
      exitCode: result.exitCode,
    });
  }
}

function shouldRun(
  when: CicdPostWhen,
  mainOutcome: "success" | "failed" | "cancelled",
): boolean {
  if (when === "always") return true;
  if (when === "success") return mainOutcome === "success";
  // "failure"
  return mainOutcome === "failed" || mainOutcome === "cancelled";
}
