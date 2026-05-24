import path from "node:path";

/**
 * Filesystem layout for CI/CD runs. Mirrors the helpers in
 * `apps/web/src/server/ci-cd/paths.ts`. Keep both sides in lockstep —
 * a worktree created on the host by these helpers has to match the
 * path web's `cicd_runs.worktree_path` ends up storing.
 */

const SHORT = (id: string) => id.slice(0, 8);

export function ciCdWorktreePath(repoPath: string, runId: string): string {
  const dir = path.dirname(repoPath);
  const base = path.basename(repoPath);
  return path.join(dir, `${base}.worktrees`, `ci-cd-${runId}`);
}

export function ciCdRunBranchName(runId: string): string {
  return `vibe/ci-cd-${runId}`;
}

export function ciCdProcessName(
  runId: string,
  stepRunId: string,
  attempt = 1,
): string {
  const base = `vibe-ci-${SHORT(runId)}-${SHORT(stepRunId)}`;
  // Suffix only attempts ≥ 2 so attempt 1 retains the historical
  // process-name shape (existing reconciler / debug tooling matches it).
  return attempt > 1 ? `${base}-a${attempt}` : base;
}

export function ciCdLogPath(stepRunId: string): string {
  return `/tmp/vibe-ci-${stepRunId}.log`;
}

export const CI_CD_KEYS_ROOT = "/tmp/vibe-ci-keys";

export function ciCdSshKeyDir(runId: string): string {
  return path.join(CI_CD_KEYS_ROOT, runId);
}

export function ciCdSshKeyPath(runId: string, stepRunId: string): string {
  return path.join(ciCdSshKeyDir(runId), `${stepRunId}.key`);
}
