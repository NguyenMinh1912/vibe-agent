import { processHost } from "../../process";

import { createCicdLogger } from "../log";
import { ciCdLogPath, ciCdProcessName } from "../paths";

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
  async start({ runId, stepRunId, worktreePath, step }) {
    const name = ciCdProcessName(runId, stepRunId);
    const logPath = ciCdLogPath(stepRunId);
    const cwd = stepWorkingDir(worktreePath, step.workingDir);
    log.info("start", {
      runId,
      stepRunId,
      stepName: step.name,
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
    });
    return { processName: name, logPath };
  },
};
