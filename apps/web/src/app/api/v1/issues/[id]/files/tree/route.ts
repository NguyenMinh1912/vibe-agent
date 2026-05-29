import { handler, ok, parseParams, parseQuery, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { WorktreeTreeQuerySchema } from "@/lib/validations/editor-schema";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "view");
  const { path: relPath } = parseQuery(req, WorktreeTreeQuerySchema);

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId, {
    userId: auth.user.id,
    userRole: auth.user.role,
  });
  const host = await getHostClientForUser(auth.user.id);
  const tree = await withHostClient(host, async () => {
    const worktreePath = await host.ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
      baseBranch: project.worktreeBaseBranch ?? undefined,
    });
    return host.listWorktreeTree({
      worktreePath,
      relPath: relPath ?? "",
    });
  });
  return ok(tree);
});
