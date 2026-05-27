import "server-only";

import { createLogger } from "@/server/log";
import type { HostClient } from "@/server/host";
import { findIssueById } from "@/server/issues/issue.repository";

const log = createLogger("agent-auto-commit");

// On a finished turn/run, stage and commit any leftover changes in the
// issue's worktree so the work doesn't sit dirty waiting on a manual
// commit. No-op when the worktree is clean or doesn't exist yet. Shared
// by the SDK runner (per-run) and the CLI finalizer (per-turn).
//
// The caller passes the host client that owns the issue's worktree
// (resolve it with `getHostClientForSession`); the worktree lives on the
// session's host, which is not necessarily the request's ambient host.
export async function autoCommitIssueChanges(
  issueId: string,
  host: HostClient,
): Promise<void> {
  const status = await host.getScmStatus(issueId).catch((err) => {
    log.error("auto-commit: failed to read scm status", err, { issueId });
    return null;
  });
  if (!status) return;

  const paths = new Set<string>();
  for (const c of status.staged) paths.add(c.path);
  for (const c of status.unstaged) paths.add(c.path);
  for (const c of status.untracked) paths.add(c.path);
  if (paths.size === 0) return;

  await host.scmStageFiles(issueId, [...paths]);

  const issue = await findIssueById(issueId);
  const subject = issue?.title?.trim() || "agent changes";
  const message = issue?.key ? `${issue.key}: ${subject}` : subject;
  await host.scmCommit(issueId, message.slice(0, 200));
}
