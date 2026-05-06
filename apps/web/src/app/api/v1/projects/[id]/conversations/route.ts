import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreateProjectConversationSchema } from "@/lib/validations/chat-schema";
import {
  createProjectConversation,
  listProjectConversations,
} from "@/server/chat";
import { getProjectById } from "@/server/projects";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  // Surface the same NOT_FOUND envelope as other project sub-routes
  // when the project is gone or the user can't see it.
  await getProjectById(id);
  const items = await listProjectConversations(id, session.user.id);
  return ok(items);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await getProjectById(id);
  const input = await parseJson(req, CreateProjectConversationSchema);
  const conversation = await createProjectConversation(id, session.user.id, input);
  return created(conversation);
});
