import {
  handler,
  ok,
  parseJson,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import {
  WorktreeFileQuerySchema,
  WorktreeFileWriteSchema,
} from "@/lib/validations/editor-schema";
import { assertCanAccessIssue } from "@/server/auth/access";
import type { UserRole } from "@/server/auth/session";
import {
  type HostClient,
  getHostClientForUser,
  withHostClient,
} from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

async function resolveWorktree(
  host: HostClient,
  issueId: string,
  actor: { userId: string; userRole: UserRole },
) {
  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId, actor);
  return host.ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
    baseBranch: project.worktreeBaseBranch ?? undefined,
  });
}

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "view");
  const { path: relPath } = parseQuery(req, WorktreeFileQuerySchema);

  const host = await getHostClientForUser(auth.user.id);
  const file = await withHostClient(host, async () => {
    const worktreePath = await resolveWorktree(host, issueId, {
      userId: auth.user.id,
      userRole: auth.user.role,
    });
    return host.readWorktreeFile({ worktreePath, relPath });
  });
  return ok(file);
});

export const PUT = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessIssue(auth.user.id, auth.user.role, issueId, "edit");
  const input = await parseJson(req, WorktreeFileWriteSchema);

  const host = await getHostClientForUser(auth.user.id);
  const file = await withHostClient(host, async () => {
    const worktreePath = await resolveWorktree(host, issueId, {
      userId: auth.user.id,
      userRole: auth.user.role,
    });
    return host.writeWorktreeFile({
      worktreePath,
      relPath: input.path,
      content: input.content,
    });
  });
  return ok(file);
});
