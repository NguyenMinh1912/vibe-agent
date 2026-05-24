import { processHost } from "../../process";

import { createCicdLogger } from "../log";
import { ciCdLogPath, ciCdProcessName } from "../paths";
import {
  buildSshCommand,
  writeSshKeyfileIfNeeded,
} from "../ssh-credentials";

import { shouldTruncateLog } from "./attempt";
import type { StepStrategy } from "./types";

const log = createCicdLogger("ci-cd-step-ssh");

/**
 * `ssh` step — write the credential's keyfile (if `authType=key`),
 * then spawn an `ssh ...` invocation as a batch process. The remote
 * command embeds the user's env vars + workingDir into the shell
 * snippet so the target host's shell parses them, not the local one.
 */
export const sshStepStrategy: StepStrategy<"ssh"> = {
  kind: "ssh",
  async start({ runId, stepRunId, worktreePath, step, attempt }) {
    const name = ciCdProcessName(runId, stepRunId, attempt);
    const logPath = ciCdLogPath(stepRunId);
    await writeSshKeyfileIfNeeded(runId, stepRunId, step.credential);
    const command = buildSshCommand({
      runId,
      stepRunId,
      step,
      credential: step.credential,
    });
    log.info("start", {
      runId,
      stepRunId,
      stepName: step.name,
      attempt: attempt ?? 1,
      target: `${step.credential.user}@${step.credential.host}:${step.credential.port}`,
      authType: step.credential.authType,
      name,
      log: logPath,
    });
    await processHost.start({
      name,
      cwd: worktreePath,
      command,
      logPath,
      mode: "batch",
      truncateLog: shouldTruncateLog(attempt),
    });
    return { processName: name, logPath };
  },
};
