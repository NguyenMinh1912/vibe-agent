import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { UpdateChatConversationSchema } from "@/lib/validations/chat-schema";
import {
  deleteConversation,
  getConversation,
  renameConversation,
} from "@/server/chat";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const conversation = await getConversation(id, session.user.id);
  return ok(conversation);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, UpdateChatConversationSchema);
  const conversation = await renameConversation(id, session.user.id, input);
  return ok(conversation);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await deleteConversation(id, session.user.id);
  return noContent();
});
