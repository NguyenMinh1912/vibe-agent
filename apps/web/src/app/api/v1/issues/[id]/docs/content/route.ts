import { handler, ok, parseJson, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { DocFileWriteSchema } from "@/lib/validations/docs-schema";
import { getHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

// Write a single markdown file inside `<worktree>/docs/`. Used by the
// docs editor when saving from TipTap. Path is constrained by
// `DocFileWriteSchema` and re-validated by `writeWorktreeFile`'s
// `resolveSafe` so the worktree root cannot be escaped.
export const PUT = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, DocFileWriteSchema);

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId);
  const worktreePath = await getHostClient().ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });

  const file = await getHostClient().writeWorktreeFile({
    worktreePath,
    relPath: input.mdPath,
    content: input.content,
  });
  return ok(file);
});
