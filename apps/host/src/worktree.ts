import path from "node:path";

import { GitError } from "simple-git";

import type {
  EnsureIssueWorktreeRequest,
  EnsureIssueWorktreeResponse,
  RemoveIssueWorktreeRequest,
  RemoveIssueWorktreeResponse,
} from "@vibe/host-protocol";

import { HostError } from "./lib/error";
import { createGit } from "./lib/git";
import { createLogger } from "./lib/log";

const log = createLogger("worktree");

// One worktree per issue, shared by every session for that issue. Lives
// directly under the project's `.worktrees` dir keyed by the issue key
// (e.g. `<repo>.worktrees/ABC-1`).
export function issueWorktreePath(repoPath: string, issueKey: string): string {
  const dir = path.dirname(repoPath);
  const base = path.basename(repoPath);
  return path.join(dir, `${base}.worktrees`, issueKey);
}

export function issueBranchName(issueKey: string): string {
  return `vibe/${issueKey}-editor`;
}

export async function ensureIssueWorktree(
  input: EnsureIssueWorktreeRequest,
): Promise<EnsureIssueWorktreeResponse> {
  const worktreePath = issueWorktreePath(input.repoPath, input.issueKey);
  const branchName = issueBranchName(input.issueKey);
  await ensureWorktree({
    repoPath: input.repoPath,
    worktreePath,
    branchName,
    baseBranch: input.baseBranch,
  });
  return { worktreePath };
}

export async function removeIssueWorktree(
  input: RemoveIssueWorktreeRequest,
): Promise<RemoveIssueWorktreeResponse> {
  await removeWorktree({
    repoPath: input.repoPath,
    worktreePath: issueWorktreePath(input.repoPath, input.issueKey),
  });
  return { removed: true };
}

async function createWorktree({
  repoPath,
  worktreePath,
  branchName,
  baseBranch,
}: {
  repoPath: string;
  worktreePath: string;
  branchName: string;
  baseBranch?: string;
}): Promise<void> {
  const git = createGit(repoPath);
  // Candidate start points for the fresh issue branch. With a configured
  // base we prefer the freshly-fetched remote ref, then the local ref;
  // with no base we branch from the repo's current HEAD (start point
  // omitted).
  const startPoints: (string | undefined)[] = baseBranch
    ? [`origin/${baseBranch}`, baseBranch]
    : [undefined];

  let lastErr: unknown;
  for (const startPoint of startPoints) {
    const args = ["worktree", "add", worktreePath, "-b", branchName];
    if (startPoint) args.push(startPoint);
    try {
      await git.raw(args);
      return;
    } catch (err) {
      const msg = err instanceof GitError ? err.message : String(err);
      // The issue branch already exists — reuse it regardless of base.
      if (msg.includes("already exists") || msg.includes("a branch named")) {
        try {
          await git.raw(["worktree", "add", worktreePath, branchName]);
          return;
        } catch (err2) {
          throw gitWorktreeError(err2);
        }
      }
      // Otherwise (e.g. the origin ref doesn't exist) try the next
      // candidate start point before giving up.
      lastErr ??= err;
    }
  }
  throw gitWorktreeError(lastErr);
}

async function ensureWorktree({
  repoPath,
  worktreePath,
  branchName,
  baseBranch,
}: {
  repoPath: string;
  worktreePath: string;
  branchName: string;
  baseBranch?: string;
}): Promise<void> {
  try {
    const { stat } = await import("node:fs/promises");
    const s = await stat(worktreePath);
    if (s.isDirectory()) return;
  } catch {
    // Path is gone — fall through to recreate.
  }
  const git = createGit(repoPath);
  if (baseBranch) {
    // Fetch the configured base so the worktree starts from an up-to-date
    // ref. Best-effort — offline / no-remote repos branch from the local
    // ref in createWorktree instead.
    await git.fetch("origin", baseBranch).catch((err) => {
      log.warn("git fetch failed, branching from local ref", {
        message: err instanceof GitError ? err.message : String(err),
      });
    });
  } else {
    // No configured base — refresh the current HEAD and branch from it.
    await git.raw(["pull", "--ff-only"]).catch((err) => {
      log.warn("git pull failed, proceeding anyway", {
        message: err instanceof GitError ? err.message : String(err),
      });
    });
  }
  // Drop any stale worktree registration before re-adding the path.
  await git.raw(["worktree", "prune"]).catch(() => undefined);
  await createWorktree({ repoPath, worktreePath, branchName, baseBranch });
}

async function removeWorktree({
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
    log.warn("remove failed", { message: msg || String(err) });
  }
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
