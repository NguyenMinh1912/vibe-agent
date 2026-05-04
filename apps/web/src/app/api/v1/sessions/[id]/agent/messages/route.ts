import {
  handler,
  noContent,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { SendAgentMessageSchema } from "@/lib/validations/session-schema";
import { getHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const body = await parseJson(req, SendAgentMessageSchema);
  await getHostClient().sendAgentMessage(id, body);
  return noContent();
});
