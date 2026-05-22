import { GitError } from "simple-git";

import { createGit } from "../lib/git";

import { createCicdLogger } from "./log";

const log = createCicdLogger("ci-cd-exec");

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

  const git = createGit(input.worktreePath);
  const status = await git.status();

  if (status.isClean()) {
    log.info("finalizeRun: no changes to commit", { runId: input.runId });
    return { filesChanged: 0, commitSha: null };
  }

  // Count all dirty entries: modified/staged files + untracked files.
  const filesChanged = status.files.length + status.not_added.length;

  await git.add("-A");

  const shortRunId = input.runId.slice(0, 8);
  const statusSuffix = input.allStepsSucceeded ? "" : " (failed)";
  const message = `ci(${input.workflowName}): run ${shortRunId}${statusSuffix}`;

  // Use environment variables to set the committer identity inline without
  // persisting config to the worktree (mirrors the original `-c user.*` flags).
  await createGit(input.worktreePath)
    .env({
      ...process.env,
      GIT_AUTHOR_NAME: "vibe-ci",
      GIT_AUTHOR_EMAIL: "ci@vibe.local",
      GIT_COMMITTER_NAME: "vibe-ci",
      GIT_COMMITTER_EMAIL: "ci@vibe.local",
    })
    .commit(message);

  let commitSha: string | null = null;
  try {
    commitSha = await git.revparse(["HEAD"]);
  } catch (err) {
    log.warn("finalizeRun: could not resolve HEAD after commit", {
      message: err instanceof GitError ? err.message : String(err),
    });
  }

  log.info("finalizeRun: committed changes", {
    runId: input.runId,
    filesChanged,
    commitSha,
  });
  return { filesChanged, commitSha };
}
