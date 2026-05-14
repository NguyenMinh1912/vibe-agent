import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { UpdateCommentSchema } from "@/lib/validations/comment-schema";
import { IdSchema } from "@/lib/validations/common";
import { assertCanAccessComment } from "@/server/auth/access";
import { deleteComment, updateComment } from "@/server/comments";

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessComment(session.user.id, session.user.role, id, "edit");
  const patch = await parseJson(req, UpdateCommentSchema);
  const comment = await updateComment(id, session.user.id, patch);
  return ok(comment);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await assertCanAccessComment(session.user.id, session.user.role, id, "edit");
  await deleteComment(id, session.user.id, session.user.role);
  return noContent();
});
