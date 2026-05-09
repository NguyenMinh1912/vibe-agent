import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { readProjectDocs } from "@/server/docs";
import { getHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

// Read the docs tree from an issue's worktree. If the worktree doesn't
// exist yet (first edit on this issue) it is created on the fly so the
// browser sees the same docs the agent will edit.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId);
  const worktreePath = await getHostClient().ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });

  const pages = await readProjectDocs(worktreePath);
  return ok(pages);
});
