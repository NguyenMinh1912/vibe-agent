import { processHost } from "../../process";

import { createCicdLogger } from "../log";
import { ciCdLogPath, ciCdProcessName } from "../paths";

import { shouldTruncateLog } from "./attempt";
import { createParallelRunner } from "./parallel-runner";
import type { StepStrategy } from "./types";

const log = createCicdLogger("ci-cd-step-parallel");

/**
 * `parallel` step — a join node that waits for the listed children to
 * reach terminal status. Children are scheduled by the DAG as siblings
 * (they share the wrapper's `dependsOn`), so this runner doesn't
 * launch them — it only polls and aggregates.
 *
 * Composite pattern: nesting (parallel-inside-parallel) is rejected
 * at spec validation in Phase 2 to keep the run-detail UI sane.
 */
export const parallelStepStrategy: StepStrategy<"parallel"> = {
  kind: "parallel",
  async start({ runId, stepRunId, worktreePath, step, attempt }) {
    const name = ciCdProcessName(runId, stepRunId, attempt);
    const logPath = ciCdLogPath(stepRunId);
    log.info("start", {
      runId,
      stepRunId,
      stepName: step.name,
      attempt: attempt ?? 1,
      childCount: step.children.length,
      name,
      log: logPath,
    });
    await processHost.start({
      name,
      cwd: worktreePath,
      logPath,
      mode: "in-process",
      runner: createParallelRunner({ runId, step }),
      truncateLog: shouldTruncateLog(attempt),
    });
    return { processName: name, logPath };
  },
};
