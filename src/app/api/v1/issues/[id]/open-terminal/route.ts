import { created, handler, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";
import { ensureIssueWorktree } from "@/server/sessions/worktree";
import { createGlobalTerminal } from "@/server/terminal";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId);
  const worktreePath = await ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });

  const term = await createGlobalTerminal(session.user.id, {
    title: issue.key,
    cwd: worktreePath,
  });
  return created(term);
});
