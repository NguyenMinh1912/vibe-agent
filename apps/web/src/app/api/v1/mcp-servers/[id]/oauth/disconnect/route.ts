import { env } from "@/config/env";
import {
  ApiError,
  handler,
  noContent,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { disconnectMcpOAuth } from "@/server/mcp-servers/oauth";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  if (!env.MCP_OAUTH_ENABLED) {
    throw ApiError.unprocessable(
      "MCP OAuth is disabled on this deployment.",
    );
  }
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await disconnectMcpOAuth({ serverId: id, userId: session.user.id });
  return noContent();
});
