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
import { getHostClient } from "@/server/host";
import { getIssueById } from "@/server/issues";
import { getProjectById } from "@/server/projects";

async function resolveWorktree(issueId: string) {
  const issue = await getIssueById(issueId);
  const project = await getProjectById(issue.projectId);
  return getHostClient().ensureIssueWorktree({
    repoPath: project.repoPath,
    issueKey: issue.key,
  });
}

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const { path: relPath } = parseQuery(req, WorktreeFileQuerySchema);

  const worktreePath = await resolveWorktree(issueId);
  const file = await getHostClient().readWorktreeFile({
    worktreePath,
    relPath,
  });
  return ok(file);
});

export const PUT = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id: issueId } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, WorktreeFileWriteSchema);

  const worktreePath = await resolveWorktree(issueId);
  const file = await getHostClient().writeWorktreeFile({
    worktreePath,
    relPath: input.path,
    content: input.content,
  });
  return ok(file);
});
