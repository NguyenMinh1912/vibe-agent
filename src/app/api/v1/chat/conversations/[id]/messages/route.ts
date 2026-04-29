import {
  created,
  handler,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreateChatMessageSchema } from "@/lib/validations/chat-schema";
import { sendMessage } from "@/server/chat";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreateChatMessageSchema);
  const result = await sendMessage(id, session.user.id, input);
  return created(result);
});
