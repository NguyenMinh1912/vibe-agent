import "server-only";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import { createLogger } from "@/server/log";
import { assertOutboundUrlAllowed } from "@/server/mcp-servers/client";

import type { OAuthClient, OAuthMetadata, OAuthTokens } from "./types";

const log = createLogger("mcp-servers/oauth/exchange");

const REQUEST_TIMEOUT_MS = 5_000;

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().min(1).optional(),
  expires_in: z.number().int().positive().optional(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
});

const TokenErrorResponseSchema = z.object({
  error: z.string(),
  error_description: z.string().optional(),
});

export class OAuthRefreshInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OAuthRefreshInvalidError";
  }
}

function buildBody(args: {
  params: Record<string, string>;
  client: OAuthClient;
}): URLSearchParams {
  const body = new URLSearchParams(args.params);
  body.set("client_id", args.client.clientId);
  // Per RFC 6749, secret goes in the body when token_endpoint_auth_method
  // is `client_secret_post` (or as Basic auth for `client_secret_basic`).
  // We picked `none` at registration but some ASes still hand back a
  // secret; if so, include it in the body — every conformant AS accepts
  // that form.
  if (args.client.clientSecret) {
    body.set("client_secret", args.client.clientSecret);
  }
  return body;
}

async function postToTokenEndpoint(args: {
  metadata: OAuthMetadata;
  body: URLSearchParams;
}): Promise<unknown> {
  const url = assertOutboundUrlAllowed(args.metadata.tokenEndpoint);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        accept: "application/json",
      },
      body: args.body,
      signal: controller.signal,
      credentials: "omit",
    });
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Token endpoint timed out after ${REQUEST_TIMEOUT_MS}ms`
        : err instanceof Error
          ? err.message
          : "Unknown fetch error";
    throw ApiError.unprocessable(`OAuth token request failed: ${message}`);
  } finally {
    clearTimeout(timer);
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw ApiError.unprocessable("OAuth token endpoint returned non-JSON");
  }
  if (!res.ok) {
    const parsed = TokenErrorResponseSchema.safeParse(body);
    const message = parsed.success
      ? `${parsed.data.error}${parsed.data.error_description ? `: ${parsed.data.error_description}` : ""}`
      : `HTTP ${res.status}`;
    if (
      parsed.success &&
      (parsed.data.error === "invalid_grant" ||
        parsed.data.error === "invalid_token")
    ) {
      throw new OAuthRefreshInvalidError(message);
    }
    throw ApiError.unprocessable(`OAuth token request rejected: ${message}`);
  }
  return body;
}

function toTokens(body: unknown): OAuthTokens {
  const parsed = TokenResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw ApiError.unprocessable(
      "OAuth token endpoint response missing access_token",
    );
  }
  const expiresAt = parsed.data.expires_in
    ? new Date(Date.now() + parsed.data.expires_in * 1000).toISOString()
    : null;
  return {
    accessToken: parsed.data.access_token,
    refreshToken: parsed.data.refresh_token ?? null,
    tokenType: parsed.data.token_type ?? "Bearer",
    scope: parsed.data.scope ?? null,
    expiresAt,
  };
}

export async function exchangeAuthorizationCode(args: {
  metadata: OAuthMetadata;
  client: OAuthClient;
  code: string;
  codeVerifier: string;
  redirectUri: string;
}): Promise<OAuthTokens> {
  log.info("exchanging authorization code", {
    tokenEndpoint: args.metadata.tokenEndpoint,
  });
  const body = buildBody({
    client: args.client,
    params: {
      grant_type: "authorization_code",
      code: args.code,
      redirect_uri: args.redirectUri,
      code_verifier: args.codeVerifier,
    },
  });
  const res = await postToTokenEndpoint({ metadata: args.metadata, body });
  return toTokens(res);
}

export async function exchangeRefreshToken(args: {
  metadata: OAuthMetadata;
  client: OAuthClient;
  refreshToken: string;
}): Promise<OAuthTokens> {
  log.info("refreshing access token", {
    tokenEndpoint: args.metadata.tokenEndpoint,
  });
  const body = buildBody({
    client: args.client,
    params: {
      grant_type: "refresh_token",
      refresh_token: args.refreshToken,
    },
  });
  const res = await postToTokenEndpoint({ metadata: args.metadata, body });
  const next = toTokens(res);
  // ASes that rotate refresh tokens return a new one; ones that don't
  // expect us to keep using the original. Fall back to the input so the
  // stored record never loses the refresh token.
  return {
    ...next,
    refreshToken: next.refreshToken ?? args.refreshToken,
  };
}
