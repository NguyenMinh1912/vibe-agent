import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessIssue } from "@/server/auth/access";
import { readProjectDocs } from "@/server/docs";
import { getHostClientForUser, withHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

// Read the docs tree from an issue's worktree. If the worktree doesn't
// exist yet (first edit on this issue) it is created on the fly so the
// browser sees the same docs the agent will edit.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "view");

  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId, {
    userId: auth.user.id,
    userRole: auth.user.role,
  });
  const host = await getHostClientForUser(auth.user.id);
  const worktreePath = await withHostClient(host, () =>
    host.ensureIssueWorktree({
      repoPath: project.repoPath,
      issueKey: issue.key,
      baseBranch: project.worktreeBaseBranch ?? undefined,
    }),
  );

  // readProjectDocs reads from the worktree filesystem; today that's
  // always the web's local FS (in-process). When `worktreePath`
  // refers to a remote host, the docs reader will need its own host
  // RPC port — tracked separately, out of scope for VIBE-87.
  const pages = await readProjectDocs(worktreePath);
  return ok(pages);
});
