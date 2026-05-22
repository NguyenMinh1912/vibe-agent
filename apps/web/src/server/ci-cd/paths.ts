import "server-only";

import path from "node:path";

const SHORT = (id: string) => id.slice(0, 8);

export function ciCdWorktreePath(repoPath: string, runId: string): string {
  const dir = path.dirname(repoPath);
  const base = path.basename(repoPath);
  return path.join(dir, `${base}.worktrees`, `ci-cd-${runId}`);
}

export function ciCdRunBranchName(runId: string): string {
  return `vibe/ci-cd-${runId}`;
}

export function ciCdProcessName(runId: string, stepRunId: string): string {
  return `vibe-ci-${SHORT(runId)}-${SHORT(stepRunId)}`;
}

export function ciCdLogPath(stepRunId: string): string {
  return `/tmp/vibe-ci-${stepRunId}.log`;
}

export function ciCdExitSentinelPath(stepRunId: string): string {
  return `/tmp/vibe-ci-${stepRunId}.exit`;
}

export function ciCdSshKeyDir(runId: string): string {
  return `/tmp/vibe-ci-keys/${runId}`;
}

export function ciCdSshKeyPath(runId: string, stepRunId: string): string {
  return path.join(ciCdSshKeyDir(runId), `${stepRunId}.key`);
}
