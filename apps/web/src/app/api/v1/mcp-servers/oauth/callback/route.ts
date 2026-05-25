import { NextResponse } from "next/server";
import { z } from "zod";

import { env } from "@/config/env";
import { ApiError, handler, parseQuery, requireSession } from "@/lib/api";
import {
  clearMcpOAuthStateCookie,
  completeMcpOAuthFlow,
  readMcpOAuthStateCookie,
} from "@/server/mcp-servers/oauth";

const CallbackQuerySchema = z.object({
  code: z.string().min(1).optional(),
  state: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  error_description: z.string().min(1).optional(),
});

function resolveReturnUrl(returnTo: string): URL {
  try {
    return new URL(returnTo, env.VIBE_WEB_URL);
  } catch {
    return new URL("/settings/mcp-servers", env.VIBE_WEB_URL);
  }
}

// Tiny HTML response that closes the popup and notifies the opener.
// Falls back to a plain redirect link if the page wasn't opened as a
// popup (e.g. the user opened the auth URL in a new tab manually).
function renderPopupCloser(args: {
  status: "success" | "error" | "denied";
  serverId: string | null;
  returnUrl: string;
  message?: string;
}): NextResponse {
  const payload = JSON.stringify({
    type: "vibe-mcp-oauth",
    status: args.status,
    serverId: args.serverId,
    message: args.message ?? null,
  });
  // The HTML below is static + JSON.stringify-escaped; no user input is
  // interpolated directly into the script body.
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>MCP OAuth</title>
  <style>
    body { font-family: -apple-system, system-ui, sans-serif; padding: 2rem; color: #111; }
    .msg { max-width: 32rem; }
    a { color: #2563eb; }
  </style>
</head>
<body>
  <div class="msg">
    <h1>${args.status === "success" ? "Connected" : args.status === "denied" ? "Connection cancelled" : "Connection failed"}</h1>
    <p>${args.status === "success" ? "You may close this window." : args.message ?? "You may close this window and try again."}</p>
    <p><a href="${args.returnUrl}">Return to settings</a></p>
  </div>
  <script>
    (function () {
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(${payload}, window.location.origin);
        }
      } catch (e) { /* ignore */ }
      // Give the opener a tick to receive the message before closing.
      setTimeout(function () {
        if (window.opener && !window.opener.closed) {
          window.close();
        } else {
          window.location.replace(${JSON.stringify(args.returnUrl)});
        }
      }, 200);
    })();
  </script>
</body>
</html>`;
  const res = new NextResponse(html, {
    status: 200,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
  clearMcpOAuthStateCookie(res);
  return res;
}

export const GET = handler(async (req) => {
  if (!env.MCP_OAUTH_ENABLED) {
    throw ApiError.unprocessable(
      "MCP OAuth is disabled on this deployment.",
    );
  }
  await requireSession(req);
  const query = parseQuery(req, CallbackQuerySchema);
  const stateCookie = readMcpOAuthStateCookie(req);

  // No state cookie → either the cookie expired or somebody is replaying
  // a stale link. Reject without touching the DB.
  if (!stateCookie) {
    return renderPopupCloser({
      status: "error",
      serverId: null,
      returnUrl: new URL("/settings/mcp-servers", env.VIBE_WEB_URL).toString(),
      message: "OAuth session expired. Please start over.",
    });
  }
  if (query.state !== stateCookie.csrf) {
    return renderPopupCloser({
      status: "error",
      serverId: stateCookie.serverId,
      returnUrl: resolveReturnUrl(stateCookie.returnTo).toString(),
      message: "OAuth state mismatch.",
    });
  }
  if (query.error) {
    const status = query.error === "access_denied" ? "denied" : "error";
    return renderPopupCloser({
      status,
      serverId: stateCookie.serverId,
      returnUrl: resolveReturnUrl(stateCookie.returnTo).toString(),
      message: query.error_description ?? query.error,
    });
  }
  if (!query.code) {
    return renderPopupCloser({
      status: "error",
      serverId: stateCookie.serverId,
      returnUrl: resolveReturnUrl(stateCookie.returnTo).toString(),
      message: "Authorization server did not return a code.",
    });
  }

  try {
    const result = await completeMcpOAuthFlow({
      statePayload: stateCookie,
      code: query.code,
    });
    const returnUrl = resolveReturnUrl(result.returnTo);
    returnUrl.searchParams.set("mcp_oauth", "success");
    returnUrl.searchParams.set("mcp_server", result.serverId);
    return renderPopupCloser({
      status: "success",
      serverId: result.serverId,
      returnUrl: returnUrl.toString(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to complete OAuth flow";
    return renderPopupCloser({
      status: "error",
      serverId: stateCookie.serverId,
      returnUrl: resolveReturnUrl(stateCookie.returnTo).toString(),
      message,
    });
  }
});
