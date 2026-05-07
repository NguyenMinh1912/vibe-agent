import { created, handler, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId);
  const host = getHostClient();
  const worktreePath = await host.ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });

  const term = await host.createGlobalTerminal(session.user.id, {
    title: issue.key,
    cwd: worktreePath,
  });
  return created(term);
});
