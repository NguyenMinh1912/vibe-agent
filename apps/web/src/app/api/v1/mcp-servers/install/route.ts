import { NextResponse } from "next/server";

import { env } from "@/config/env";
import {
  ApiError,
  created,
  handler,
  parseJson,
  requireSession,
} from "@/lib/api";
import {
  InstallMcpServerSchema,
  type InstallMcpServerResult,
} from "@/lib/validations/mcp-server-schema";
import { createLogger } from "@/server/log";
import { installMcpServerFromCatalog } from "@/server/mcp-servers";
import {
  encodeMcpOAuthStateCookieValue,
  MCP_OAUTH_STATE_COOKIE_NAME,
  MCP_OAUTH_STATE_MAX_AGE_SECONDS,
} from "@/server/mcp-servers/oauth";

const log = createLogger("api/mcp-servers/install");

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, InstallMcpServerSchema);

  if (input.authKind === "oauth" && !env.MCP_OAUTH_ENABLED) {
    log.warn("install rejected — MCP_OAUTH_ENABLED is false", {
      templateId: input.templateId,
    });
    throw ApiError.unprocessable(
      "MCP OAuth is disabled on this deployment (set MCP_OAUTH_ENABLED=true to enable).",
    );
  }

  const result = await installMcpServerFromCatalog({
    input,
    ownerUserId: session.user.id,
  });

  const body: InstallMcpServerResult = {
    server: result.server,
    oauthStart: result.oauth
      ? { authorizationUrl: result.oauth.authorizationUrl }
      : undefined,
  };

  if (!result.oauth) {
    return created(body);
  }

  // Mirror the cookie-setting from /[id]/oauth/start so the popup
  // can be opened immediately after the install round-trip.
  const res = NextResponse.json(
    { ok: true, data: body },
    { status: 201 },
  );
  res.cookies.set(
    MCP_OAUTH_STATE_COOKIE_NAME,
    encodeMcpOAuthStateCookieValue(result.oauth.statePayload),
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
