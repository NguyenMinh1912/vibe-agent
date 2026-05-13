import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { createCicdLogger } from "./log";

const log = createCicdLogger("ci-cd-exec");
const execFileP = promisify(execFile);

/**
 * Auto-commit logic invoked once a run reaches its terminal state. Rolls
 * any pending edits in the run's worktree into a single commit so the
 * web UI can show the resulting SHA and the worktree is left clean for
 * the next consumer (a follow-up "open in editor" or a PR).
 */

export type FinalizeRunInput = {
  runId: string;
  worktreePath: string;
  workflowName: string;
  allStepsSucceeded: boolean;
};

export type FinalizeRunResult = {
  filesChanged: number;
  commitSha: string | null;
};

export async function finalizeRun(
  input: FinalizeRunInput,
): Promise<FinalizeRunResult> {
  log.info("finalizeRun: checking for changes", {
    runId: input.runId,
    worktreePath: input.worktreePath,
    allStepsSucceeded: input.allStepsSucceeded,
  });
  const status = await execFileP("git", [
    "-C",
    input.worktreePath,
    "status",
    "--porcelain",
  ]);
  const dirtyLines = status.stdout
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const filesChanged = dirtyLines.length;

  if (filesChanged === 0) {
    log.info("finalizeRun: no changes to commit", { runId: input.runId });
    return { filesChanged, commitSha: null };
  }

  await execFileP("git", ["-C", input.worktreePath, "add", "-A"]);
  const shortRunId = input.runId.slice(0, 8);
  const statusSuffix = input.allStepsSucceeded ? "" : " (failed)";
  const message = `ci(${input.workflowName}): run ${shortRunId}${statusSuffix}`;
  await execFileP("git", [
    "-C",
    input.worktreePath,
    "-c",
    "user.name=vibe-ci",
    "-c",
    "user.email=ci@vibe.local",
    "commit",
    "-m",
    message,
  ]);
  const { stdout } = await execFileP("git", [
    "-C",
    input.worktreePath,
    "rev-parse",
    "HEAD",
  ]);
  const commitSha = stdout.trim();
  log.info("finalizeRun: committed changes", {
    runId: input.runId,
    filesChanged,
    commitSha,
  });
  return { filesChanged, commitSha };
}
