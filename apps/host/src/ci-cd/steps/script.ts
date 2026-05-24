import { processHost } from "../../process";

import { createCicdLogger } from "../log";
import { ciCdLogPath, ciCdProcessName } from "../paths";

import { shouldTruncateLog } from "./attempt";
import type { StepStrategy } from "./types";
import { stepWorkingDir } from "./working-dir";

const log = createCicdLogger("ci-cd-step-script");

/**
 * `script` step — pass the user's shell snippet straight through to
 * `/bin/sh -c`. The child's natural exit code is what we report; we do
 * not inject `set -e`, mirroring the prior `set +e` default. Users who
 * want fail-fast write `set -e` themselves.
 */
export const scriptStepStrategy: StepStrategy<"script"> = {
  kind: "script",
  async start({ runId, stepRunId, worktreePath, step, attempt }) {
    const name = ciCdProcessName(runId, stepRunId, attempt);
    const logPath = ciCdLogPath(stepRunId);
    const cwd = stepWorkingDir(worktreePath, step.workingDir);
    log.info("start", {
      runId,
      stepRunId,
      stepName: step.name,
      attempt: attempt ?? 1,
      cwd,
      name,
      log: logPath,
    });
    await processHost.start({
      name,
      cwd,
      command: step.script,
      env: step.env,
      logPath,
      mode: "batch",
      truncateLog: shouldTruncateLog(attempt),
    });
    return { processName: name, logPath };
  },
};
