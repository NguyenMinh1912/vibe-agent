import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { promisify } from "node:util";

import { HostError } from "../lib/error";

import { createCicdLogger } from "./log";
import { ciCdRunBranchName, ciCdSshKeyDir, ciCdWorktreePath } from "./paths";

const log = createCicdLogger("ci-cd-exec");
const execFileP = promisify(execFile);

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

  // Best-effort fetch so we branch off something recent. A failed fetch
  // (offline, no remote) shouldn't block local runs.
  await execFileP("git", ["-C", repoPath, "fetch", "origin", baseBranch]).catch(
    (err) => {
      log.warn("git fetch failed, branching from local ref", {
        runId,
        baseBranch,
        stderr: extractStderr(err),
      });
    },
  );

  await execFileP("git", ["-C", repoPath, "worktree", "prune"]).catch(
    () => undefined,
  );

  const tryAdd = async (startPoint: string): Promise<void> => {
    await execFileP("git", [
      "-C",
      repoPath,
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
      stderr: extractStderr(firstErr),
    });
    try {
      await tryAdd(baseBranch);
      log.info("ensureCiCdWorktree: added from local ref", {
        runId,
        startPoint: baseBranch,
      });
    } catch {
      throw worktreeError(firstErr);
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
  await execFileP("git", [
    "-C",
    input.repoPath,
    "worktree",
    "remove",
    "--force",
    input.worktreePath,
  ]).catch((err) => {
    const stderr = extractStderr(err);
    if (stderr.includes("not a working tree") || stderr.includes("ENOENT")) {
      return;
    }
    log.warn("worktree remove failed", { runId: input.runId, stderr });
  });
  await rm(ciCdSshKeyDir(input.runId), { recursive: true, force: true }).catch(
    () => undefined,
  );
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
