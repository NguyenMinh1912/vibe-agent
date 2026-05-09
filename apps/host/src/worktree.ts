import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import type {
  EnsureIssueWorktreeRequest,
  EnsureIssueWorktreeResponse,
  RemoveIssueWorktreeRequest,
  RemoveIssueWorktreeResponse,
} from "@vibe/host-protocol";

import { HostError } from "./lib/error";

const execFileP = promisify(execFile);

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
  await ensureWorktree({ repoPath: input.repoPath, worktreePath, branchName });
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

async function ensureWorktree({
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
  // Pull latest code so the new worktree starts from an up-to-date base.
  await execFileP("git", ["-C", repoPath, "pull", "--ff-only"]).catch((err) => {
    console.warn(
      "[worktree] git pull failed, proceeding anyway:",
      extractStderr(err),
    );
  });
  // Drop any stale worktree registration before re-adding the path.
  await execFileP("git", ["-C", repoPath, "worktree", "prune"]).catch(
    () => undefined,
  );
  await createWorktree({ repoPath, worktreePath, branchName });
}

async function removeWorktree({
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

function worktreeError(err: unknown): HostError {
  const stderr = extractStderr(err);
  if (stderr.includes("ENOENT") && stderr.includes("git")) {
    return HostError.unprocessable("git is not installed on the server");
  }
  return HostError.unprocessable(`git worktree failed: ${stderr.trim()}`);
}
