import "server-only";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import { createLogger } from "@/server/log";
import { assertOutboundUrlAllowed } from "@/server/mcp-servers/client";

import type { OAuthClient, OAuthMetadata } from "./types";

const log = createLogger("mcp-servers/oauth/register");

const REQUEST_TIMEOUT_MS = 5_000;

const ClientRegistrationResponseSchema = z.object({
  client_id: z.string().min(1),
  client_secret: z.string().min(1).optional(),
});

export const CLIENT_NAME = "vibe-agent";

// RFC 7591 Dynamic Client Registration. We always ask for both
// authorization_code and refresh_token, public client (no secret), with
// our fixed redirect URI. If the AS lacks a registration endpoint we
// surface a typed error so the UI can render a helpful message.
export async function registerOAuthClient(args: {
  metadata: OAuthMetadata;
  redirectUri: string;
}): Promise<OAuthClient> {
  if (!args.metadata.registrationEndpoint) {
    throw ApiError.unprocessable(
      "This MCP server's authorization server does not support Dynamic Client Registration. Manual client setup is not supported yet.",
    );
  }

  const url = assertOutboundUrlAllowed(args.metadata.registrationEndpoint);
  log.info("registering OAuth client", { url: url.toString() });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        client_name: CLIENT_NAME,
        redirect_uris: [args.redirectUri],
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
        // Public client (PKCE), no secret. Some ASes still issue one
        // anyway — that's fine, we honor it on token exchange.
        token_endpoint_auth_method: "none",
      }),
      signal: controller.signal,
      credentials: "omit",
    });
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Client registration timed out after ${REQUEST_TIMEOUT_MS}ms`
        : err instanceof Error
          ? err.message
          : "Unknown fetch error";
    throw ApiError.unprocessable(`OAuth client registration failed: ${message}`);
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    const bodyText = await res.text().catch(() => "");
    throw ApiError.unprocessable(
      `OAuth client registration returned HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 256)}` : ""}`,
    );
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw ApiError.unprocessable(
      "OAuth client registration returned non-JSON response",
    );
  }
  const parsed = ClientRegistrationResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw ApiError.unprocessable(
      "OAuth client registration response is missing client_id",
    );
  }
  return {
    clientId: parsed.data.client_id,
    clientSecret: parsed.data.client_secret ?? null,
  };
}
