import { processHost } from "../../process";

import { createCicdLogger } from "../log";
import { ciCdLogPath, ciCdProcessName } from "../paths";

import { createAgentRunner } from "./agent-runner";
import { shouldTruncateLog } from "./attempt";
import type { StepStrategy } from "./types";

const log = createCicdLogger("ci-cd-step-agent");

/**
 * `agent` step — runs a Claude Agent SDK session as a CI/CD step. The
 * SDK runs in-process inside the host node; the unified ProcessHost
 * "in-process" backend gives us a synthetic `ProcessHandle` so the
 * shared wait/kill plumbing in `process-step.ts` keeps working
 * unchanged.
 *
 * Auth follows the SDK matrix (Claude Pro/Max OAuth, API key, Bedrock,
 * Vertex, Anthropic-shape gateway). Per-step `credentialEnv` overrides
 * env vars seen by the SDK without touching the host's `process.env`.
 */
export const agentStepStrategy: StepStrategy<"agent"> = {
  kind: "agent",
  async start({ runId, stepRunId, worktreePath, step, attempt }) {
    const name = ciCdProcessName(runId, stepRunId, attempt);
    const logPath = ciCdLogPath(stepRunId);
    log.info("start", {
      runId,
      stepRunId,
      stepName: step.name,
      attempt: attempt ?? 1,
      maxTurns: step.maxTurns,
      model: step.model ?? "default",
      cwd: worktreePath,
      name,
      log: logPath,
    });
    await processHost.start({
      name,
      cwd: worktreePath,
      logPath,
      mode: "in-process",
      runner: createAgentRunner({ runId, stepRunId, worktreePath, step }),
      truncateLog: shouldTruncateLog(attempt),
    });
    return { processName: name, logPath };
  },
};
