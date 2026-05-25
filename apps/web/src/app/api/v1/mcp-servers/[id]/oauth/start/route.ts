import { NextResponse } from "next/server";
import { z } from "zod";

import { env } from "@/config/env";
import {
  ApiError,
  handler,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { createLogger } from "@/server/log";
import {
  encodeMcpOAuthStateCookieValue,
  MCP_OAUTH_STATE_COOKIE_NAME,
  MCP_OAUTH_STATE_MAX_AGE_SECONDS,
  startMcpOAuthFlow,
} from "@/server/mcp-servers/oauth";

const log = createLogger("api/mcp-servers/oauth/start");

// `returnTo` is where the form lives — we keep it small and same-origin
// (the callback validates by passing it through next URL resolution
// against VIBE_WEB_URL). Default to the server list page if the caller
// omits it.
const StartBodySchema = z.object({
  returnTo: z.string().min(1).max(500).optional(),
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  if (!env.MCP_OAUTH_ENABLED) {
    log.warn("oauth start rejected — MCP_OAUTH_ENABLED is false");
    throw ApiError.unprocessable(
      "MCP OAuth is disabled on this deployment (set MCP_OAUTH_ENABLED=true to enable).",
    );
  }
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { returnTo } = await parseJson(req, StartBodySchema);
  log.info("oauth start", { serverId: id, userId: session.user.id });

  const { authorizationUrl, statePayload } = await startMcpOAuthFlow({
    serverId: id,
    userId: session.user.id,
    returnTo: returnTo ?? "/settings/mcp-servers",
  });

  const res = NextResponse.json(
    {
      ok: true,
      data: { authorizationUrl },
    },
    { status: 200 },
  );
  res.cookies.set(
    MCP_OAUTH_STATE_COOKIE_NAME,
    encodeMcpOAuthStateCookieValue(statePayload),
    {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: MCP_OAUTH_STATE_MAX_AGE_SECONDS,
    },
  );
  return res;
});
