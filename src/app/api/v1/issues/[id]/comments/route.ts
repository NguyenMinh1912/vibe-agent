import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { CreateCommentSchema } from "@/lib/validations/comment-schema";
import { IdSchema } from "@/lib/validations/common";
import { createIssueComment, listIssueComments } from "@/server/comments";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const comments = await listIssueComments(id);
  return ok(comments);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreateCommentSchema);
  const comment = await createIssueComment(id, session.user.id, input);
  return created(comment);
});
