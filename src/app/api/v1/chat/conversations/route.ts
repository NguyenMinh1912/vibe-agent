import {
  created,
  handler,
  ok,
  parseJson,
  requireSession,
} from "@/lib/api";
import { CreateChatConversationSchema } from "@/lib/validations/chat-schema";
import { createConversation, listConversations } from "@/server/chat";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const items = await listConversations(session.user.id);
  return ok(items);
});

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateChatConversationSchema);
  const conversation = await createConversation(session.user.id, input);
  return created(conversation);
});
