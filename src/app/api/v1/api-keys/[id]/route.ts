import {
  handler,
  noContent,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { revokeApiKeyForUser } from "@/server/auth";

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await revokeApiKeyForUser(id, session.user.id);
  return noContent();
});
