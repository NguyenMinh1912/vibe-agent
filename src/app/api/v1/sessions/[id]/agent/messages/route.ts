import {
  handler,
  noContent,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { SendAgentMessageSchema } from "@/lib/validations/session-schema";
import { sendAgentMessage } from "@/server/sessions";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const body = await parseJson(req, SendAgentMessageSchema);
  await sendAgentMessage(id, body);
  return noContent();
});
