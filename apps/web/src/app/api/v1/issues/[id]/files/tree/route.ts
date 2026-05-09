import { handler, ok, parseParams, parseQuery, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { WorktreeTreeQuerySchema } from "@/lib/validations/editor-schema";
import { getHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const { path: relPath } = parseQuery(req, WorktreeTreeQuerySchema);

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId);
  const host = getHostClient();
  const worktreePath = await host.ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });

  const tree = await host.listWorktreeTree({
    worktreePath,
    relPath: relPath ?? "",
  });
  return ok(tree);
});
