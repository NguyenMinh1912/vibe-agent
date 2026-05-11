import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { rotateHostToken } from "@/server/hosts";

/**
 * Mint a new API key for an existing host. Returns the plaintext token
 * exactly once; the previous key stops authenticating immediately and
 * any open WS connection from the host is closed with `token_revoked`.
 */
export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const result = await rotateHostToken(session.user.id, id);
  return ok(result);
});
