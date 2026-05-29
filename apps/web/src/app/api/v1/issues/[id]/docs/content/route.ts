import { handler, ok, parseJson, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { DocFileWriteSchema } from "@/lib/validations/docs-schema";
import { assertCanAccessIssue } from "@/server/auth/access";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

// Write a single markdown file inside `<worktree>/docs/`. Used by the
// docs editor when saving from TipTap. Path is constrained by
// `DocFileWriteSchema` and re-validated by `writeWorktreeFile`'s
// `resolveSafe` so the worktree root cannot be escaped.
export const PUT = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "edit");
  const input = await parseJson(req, DocFileWriteSchema);

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId, {
    userId: auth.user.id,
    userRole: auth.user.role,
  });
  const host = await getHostClientForUser(auth.user.id);
  const file = await withHostClient(host, async () => {
    const worktreePath = await host.ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
      baseBranch: project.worktreeBaseBranch ?? undefined,
    });
    return host.writeWorktreeFile({
      worktreePath,
      relPath: input.mdPath,
      content: input.content,
    });
  });
  return ok(file);
});
