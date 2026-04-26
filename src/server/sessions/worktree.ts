import "server-only";

import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { ApiError } from "@/lib/api";

const execFileP = promisify(execFile);

// Worktrees live in a sibling directory next to the project repo, e.g.
// `/workspace/myrepo` → `/workspace/myrepo.worktrees/<issueId>/<sessionId>`.
// This keeps each project's worktrees co-located with its repo and out of
// the repo's own working tree.
export function worktreePathFor(
  repoPath: string,
  issueId: string,
  sessionId: string,
): string {
  const dir = path.dirname(repoPath);
  const base = path.basename(repoPath);
  return path.join(dir, `${base}.worktrees`, issueId, sessionId);
}

// One worktree per issue, shared by every session for that issue. Lives
// directly under the project's `.worktrees` dir keyed by issue id.
export function issueWorktreePath(repoPath: string, issueId: string): string {
  const dir = path.dirname(repoPath);
  const base = path.basename(repoPath);
  return path.join(dir, `${base}.worktrees`, issueId);
}

export function issueBranchName(issueId: string): string {
  return `vibe/${issueId.slice(0, 8)}-editor`;
}

export async function ensureIssueWorktree({
  repoPath,
  issueId,
}: {
  repoPath: string;
  issueId: string;
}): Promise<string> {
  const worktreePath = issueWorktreePath(repoPath, issueId);
  const branchName = issueBranchName(issueId);
  await ensureWorktree({ repoPath, worktreePath, branchName });
  return worktreePath;
}

export async function removeIssueWorktree({
  repoPath,
  issueId,
}: {
  repoPath: string;
  issueId: string;
}): Promise<void> {
  await removeWorktree({
    repoPath,
    worktreePath: issueWorktreePath(repoPath, issueId),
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
  try {
    await execFileP("git", [
      "-C",
      repoPath,
      "worktree",
      "add",
      worktreePath,
      "-b",
      branchName,
    ]);
    return;
  } catch (err) {
    const stderr = extractStderr(err);
    if (
      stderr.includes("already exists") ||
      stderr.includes("a branch named")
    ) {
      try {
        await execFileP("git", [
          "-C",
          repoPath,
          "worktree",
          "add",
          worktreePath,
          branchName,
        ]);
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
  // Drop any stale worktree registration before re-adding the path.
  await execFileP("git", ["-C", repoPath, "worktree", "prune"]).catch(
    () => undefined,
  );
  await createWorktree({ repoPath, worktreePath, branchName });
}

export async function removeWorktree({
  repoPath,
  worktreePath,
}: {
  repoPath: string;
  worktreePath: string;
}): Promise<void> {
  try {
    await execFileP("git", [
      "-C",
      repoPath,
      "worktree",
      "remove",
      "--force",
      worktreePath,
    ]);
  } catch (err) {
    const stderr = extractStderr(err);
    if (stderr.includes("not a working tree") || stderr.includes("ENOENT")) {
      return;
    }
    // Non-fatal — log and continue so cleanup paths don't get stuck.
    console.warn("[worktree.remove] failed", stderr || err);
  }
}

function extractStderr(err: unknown): string {
  if (err && typeof err === "object" && "stderr" in err) {
    const s = (err as { stderr?: unknown }).stderr;
    if (typeof s === "string") return s;
    if (s instanceof Buffer) return s.toString("utf8");
  }
  return err instanceof Error ? err.message : String(err);
}

function worktreeError(err: unknown): ApiError {
  const stderr = extractStderr(err);
  if (stderr.includes("ENOENT") && stderr.includes("git")) {
    return ApiError.unprocessable("git is not installed on the server");
  }
  return ApiError.unprocessable(`git worktree failed: ${stderr.trim()}`);
}
