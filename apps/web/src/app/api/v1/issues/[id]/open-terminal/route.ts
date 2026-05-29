import { created, handler, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(session.user.id, session.user.role, issueId, "edit");

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId, {
    userId: session.user.id,
    userRole: session.user.role,
  });
  const host = await getHostClientForUser(session.user.id);
  const term = await withHostClient(host, async () => {
    const worktreePath = await host.ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
      baseBranch: project.worktreeBaseBranch ?? undefined,
    });
    return host.createGlobalTerminal(session.user.id, {
      title: issue.key,
      cwd: worktreePath,
    });
  });
  return created(term);
});
