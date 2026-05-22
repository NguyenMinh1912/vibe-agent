import { rm } from "node:fs/promises";

import { GitError } from "simple-git";

import { HostError } from "../lib/error";
import { createGit } from "../lib/git";

import { createCicdLogger } from "./log";
import { ciCdRunBranchName, ciCdSshKeyDir, ciCdWorktreePath } from "./paths";

const log = createCicdLogger("ci-cd-exec");

/**
 * Git worktree lifecycle for CI/CD runs. Each run lives in
 * `<repo>.worktrees/ci-cd-<runId>` on its own branch `vibe/ci-cd-<runId>`
 * so concurrent runs (or a run + a human-driven session) can't step
 * on each other.
 */

export type EnsureWorktreeInput = {
  runId: string;
  repoPath: string;
  baseBranch: string;
};

export type EnsureWorktreeResult = {
  worktreePath: string;
  runBranch: string;
};

export async function ensureCiCdWorktree(
  input: EnsureWorktreeInput,
): Promise<EnsureWorktreeResult> {
  const { runId, repoPath, baseBranch } = input;
  const worktreePath = ciCdWorktreePath(repoPath, runId);
  const runBranch = ciCdRunBranchName(runId);

  log.info("ensureCiCdWorktree: starting", {
    runId,
    repoPath,
    baseBranch,
    worktreePath,
    runBranch,
  });

  const git = createGit(repoPath);

  // Best-effort fetch so we branch off something recent. A failed fetch
  // (offline, no remote) shouldn't block local runs.
  await git.fetch("origin", baseBranch).catch((err) => {
    log.warn("git fetch failed, branching from local ref", {
      runId,
      baseBranch,
      message: err instanceof GitError ? err.message : String(err),
    });
  });

  await git.raw(["worktree", "prune"]).catch(() => undefined);

  const tryAdd = async (startPoint: string): Promise<void> => {
    await git.raw([
      "worktree",
      "add",
      "-B",
      runBranch,
      worktreePath,
      startPoint,
    ]);
  };

  try {
    await tryAdd(`origin/${baseBranch}`);
    log.info("ensureCiCdWorktree: added from origin", {
      runId,
      startPoint: `origin/${baseBranch}`,
    });
  } catch (firstErr) {
    log.warn("ensureCiCdWorktree: origin add failed, trying local ref", {
      runId,
      message: firstErr instanceof GitError ? firstErr.message : String(firstErr),
    });
    try {
      await tryAdd(baseBranch);
      log.info("ensureCiCdWorktree: added from local ref", {
        runId,
        startPoint: baseBranch,
      });
    } catch {
      throw gitWorktreeError(firstErr);
    }
  }

  return { worktreePath, runBranch };
}

export async function removeCiCdWorktree(input: {
  runId: string;
  repoPath: string;
  worktreePath: string;
}): Promise<void> {
  log.info("removeCiCdWorktree", {
    runId: input.runId,
    worktreePath: input.worktreePath,
  });

  const git = createGit(input.repoPath);
  await git
    .raw(["worktree", "remove", "--force", input.worktreePath])
    .catch((err) => {
      const msg = err instanceof GitError ? err.message : String(err);
      if (msg.includes("not a working tree") || msg.includes("ENOENT")) return;
      log.warn("worktree remove failed", { runId: input.runId, message: msg });
    });

  await rm(ciCdSshKeyDir(input.runId), { recursive: true, force: true }).catch(
    () => undefined,
  );
}

function gitWorktreeError(err: unknown): HostError {
  const msg =
    err instanceof GitError
      ? err.message
      : err instanceof Error
        ? err.message
        : String(err);
  if (msg.includes("ENOENT") && msg.includes("git")) {
    return HostError.unprocessable("git is not installed on the server");
  }
  return HostError.unprocessable(`git worktree failed: ${msg.trim()}`);
}
