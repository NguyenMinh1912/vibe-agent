import "server-only";

import path from "node:path";

import { GitError } from "simple-git";

import { ApiError } from "@/lib/api";
import { createGit } from "@/server/lib/git";

// One worktree per issue, shared by every session for that issue. Lives
// directly under the project's `.worktrees` dir keyed by the human-readable
// issue key (e.g. `<repo>.worktrees/ABC-1`) so the path is recognisable on
// disk. Issue keys are constrained to `[A-Z][A-Z0-9]+-\d+`, so they are
// safe to use as a path segment without escaping.
export function issueWorktreePath(repoPath: string, issueKey: string): string {
  const dir = path.dirname(repoPath);
  const base = path.basename(repoPath);
  return path.join(dir, `${base}.worktrees`, issueKey);
}

export function issueBranchName(issueKey: string): string {
  return `vibe/${issueKey}-editor`;
}

export async function ensureIssueWorktree({
  repoPath,
  issueKey,
}: {
  repoPath: string;
  issueKey: string;
}): Promise<string> {
  const worktreePath = issueWorktreePath(repoPath, issueKey);
  const branchName = issueBranchName(issueKey);
  await ensureWorktree({ repoPath, worktreePath, branchName });
  return worktreePath;
}

export async function removeIssueWorktree({
  repoPath,
  issueKey,
}: {
  repoPath: string;
  issueKey: string;
}): Promise<void> {
  await removeWorktree({
    repoPath,
    worktreePath: issueWorktreePath(repoPath, issueKey),
  });
}

export async function createWorktree({
  repoPath,
  worktreePath,
  branchName,
}: {
  repoPath: string;
  worktreePath: string;
  branchName: string;
}): Promise<void> {
  const git = createGit(repoPath);
  try {
    await git.raw(["worktree", "add", worktreePath, "-b", branchName]);
  } catch (err) {
    const msg = err instanceof GitError ? err.message : String(err);
    if (msg.includes("already exists") || msg.includes("a branch named")) {
      try {
        await git.raw(["worktree", "add", worktreePath, branchName]);
        return;
      } catch (err2) {
        throw worktreeError(err2);
      }
    }
    throw worktreeError(err);
  }
}

export async function ensureWorktree({
  repoPath,
  worktreePath,
  branchName,
}: {
  repoPath: string;
  worktreePath: string;
  branchName: string;
}): Promise<void> {
  try {
    const { stat } = await import("node:fs/promises");
    const s = await stat(worktreePath);
    if (s.isDirectory()) return;
  } catch {
    // Path is gone — fall through to recreate.
  }
  const git = createGit(repoPath);
  // Pull latest code so the new worktree starts from an up-to-date base.
  await git.raw(["pull", "--ff-only"]).catch((err) => {
    console.warn(
      "[worktree] git pull failed, proceeding anyway:",
      err instanceof GitError ? err.message : String(err),
    );
  });
  // Drop any stale worktree registration before re-adding the path.
  await git.raw(["worktree", "prune"]).catch(() => undefined);
  await createWorktree({ repoPath, worktreePath, branchName });
}

export async function removeWorktree({
  repoPath,
  worktreePath,
}: {
  repoPath: string;
  worktreePath: string;
}): Promise<void> {
  const git = createGit(repoPath);
  try {
    await git.raw(["worktree", "remove", "--force", worktreePath]);
  } catch (err) {
    const msg = err instanceof GitError ? err.message : String(err);
    if (msg.includes("not a working tree") || msg.includes("ENOENT")) {
      return;
    }
    // Non-fatal — log and continue so cleanup paths don't get stuck.
    console.warn("[worktree.remove] failed", msg || err);
  }
}

function worktreeError(err: unknown): ApiError {
  const msg =
    err instanceof GitError
      ? err.message
      : err instanceof Error
        ? err.message
        : String(err);
  if (msg.includes("ENOENT") && msg.includes("git")) {
    return ApiError.unprocessable("git is not installed on the server");
  }
  return ApiError.unprocessable(`git worktree failed: ${msg.trim()}`);
}
