import {
  handler,
  noContent,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { InputSchema } from "@/lib/validations/session-schema";
import { getHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const body = await parseJson(req, InputSchema);
  await getHostClient().sendInput(id, body.data);
  return noContent();
});
