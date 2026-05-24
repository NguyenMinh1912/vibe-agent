import { processHost } from "../../process";

import { createCicdLogger } from "../log";
import { ciCdLogPath, ciCdProcessName } from "../paths";
import * as repo from "../repository";

import { shouldTruncateLog } from "./attempt";
import {
  createConditionRunner,
  type ConditionStepStates,
} from "./condition-runner";
import type { StepStrategy } from "./types";

const log = createCicdLogger("ci-cd-step-condition");

/**
 * `condition` step — evaluates `step.if` and skips the un-taken
 * branch's referenced step ids by emitting synthetic `step_finished`
 * events for them. The condition step itself always exits 0 unless
 * the expression fails to parse.
 *
 * Runs under ProcessHost's in-process backend so the unified wait/
 * kill plumbing applies. Cancellation aborts the (very short) eval.
 */
export const conditionStepStrategy: StepStrategy<"condition"> = {
  kind: "condition",
  async start({ runId, stepRunId, worktreePath, step, attempt }) {
    const name = ciCdProcessName(runId, stepRunId, attempt);
    const logPath = ciCdLogPath(stepRunId);

    // Snapshot per-id state for the eval context. We parse step_json
    // once to recover each step's `id` (the host's `cicd_step_state`
    // row is keyed by stepIndex, not id).
    const stepsById: Map<
      string,
      { status: string; exitCode: number | null; stepRunId: string }
    > = new Map();
    for (const row of repo.getStepStates(runId)) {
      const id = idFromStepJson(row.stepJson);
      if (id == null) continue;
      stepsById.set(id, {
        status: row.status,
        exitCode: row.exitCode,
        stepRunId: row.stepRunId,
      });
    }

    log.info("start", {
      runId,
      stepRunId,
      stepName: step.name,
      attempt: attempt ?? 1,
      stepsKnown: stepsById.size,
      thenCount: step.then.length,
      elseCount: step.else.length,
    });

    await processHost.start({
      name,
      cwd: worktreePath,
      logPath,
      mode: "in-process",
      runner: createConditionRunner({
        step,
        stepsById: stepsById as ConditionStepStates,
        applySkip: (stepRunIds, branch) =>
          emitSkips(runId, stepRunIds, branch),
      }),
      truncateLog: shouldTruncateLog(attempt),
    });
    return { processName: name, logPath };
  },
};

// ---- Internals ------------------------------------------------------

function idFromStepJson(json: string): string | null {
  try {
    const parsed = JSON.parse(json);
    if (parsed && typeof parsed === "object" && typeof parsed.id === "string") {
      return parsed.id;
    }
    return null;
  } catch {
    return null;
  }
}

function emitSkips(
  runId: string,
  stepRunIds: string[],
  branch: "then" | "else",
): void {
  for (const stepRunId of stepRunIds) {
    // Re-check status under the latest row in case something else
    // skipped this step between snapshot and now.
    const states = repo.getStepStates(runId);
    const row = states.find((s) => s.stepRunId === stepRunId);
    if (!row) continue;
    if (
      row.status === "success" ||
      row.status === "failed" ||
      row.status === "skipped" ||
      row.status === "cancelled"
    ) {
      continue;
    }
    repo.emitStepFinished({
      runId,
      stepRunId,
      status: "skipped",
      exitCode: null,
      logOffset: row.logOffset,
      finishedAt: Date.now(),
      output: { skippedBy: "condition", branch },
    });
    log.info("skipped via condition", {
      runId,
      stepRunId,
      branch,
    });
  }
}
