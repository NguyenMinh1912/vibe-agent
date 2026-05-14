import "server-only";

import { ApiError } from "@/lib/api";
import { env } from "@/config/env";

export type GithubAppConfig = {
  clientId: string;
  clientSecret: string;
  appName: string | null;
};

export function getGithubAppConfig(): GithubAppConfig {
  const clientId = env.GITHUB_APP_CLIENT_ID;
  const clientSecret = env.GITHUB_APP_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw ApiError.unprocessable(
      "GitHub App is not configured on this server. Set GITHUB_APP_CLIENT_ID and GITHUB_APP_CLIENT_SECRET in the environment.",
    );
  }
  return {
    clientId,
    clientSecret,
    appName: env.GITHUB_APP_NAME ?? null,
  };
}

export function buildAuthorizeUrl(args: {
  clientId: string;
  state: string;
  redirectUri: string;
}): string {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", args.clientId);
  url.searchParams.set("state", args.state);
  url.searchParams.set("redirect_uri", args.redirectUri);
  return url.toString();
}

type AccessTokenResponse = {
  access_token?: string;
  token_type?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
};

export type ExchangedToken = {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: Date | null;
};

export class GithubRefreshTokenInvalidError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GithubRefreshTokenInvalidError";
  }
}

async function postToTokenEndpoint(
  body: Record<string, string>,
): Promise<AccessTokenResponse> {
  const res = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw ApiError.badRequest(
      `GitHub token request failed (${res.status})`,
    );
  }
  return (await res.json()) as AccessTokenResponse;
}

function toExchangedToken(body: AccessTokenResponse): ExchangedToken {
  const expiresAt = body.expires_in
    ? new Date(Date.now() + body.expires_in * 1000)
    : null;
  return {
    accessToken: body.access_token!,
    refreshToken: body.refresh_token ?? null,
    expiresAt,
  };
}

export async function exchangeCode(args: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<ExchangedToken> {
  const body = await postToTokenEndpoint({
    client_id: args.clientId,
    client_secret: args.clientSecret,
    code: args.code,
    redirect_uri: args.redirectUri,
  });
  if (body.error || !body.access_token) {
    throw ApiError.badRequest(
      body.error_description ?? body.error ?? "GitHub token exchange failed",
    );
  }
  return toExchangedToken(body);
}

// GitHub App user-to-server access tokens expire after 8 hours; the
// matching refresh token lasts 6 months and can be exchanged for a new
// pair via the same /login/oauth/access_token endpoint with
// grant_type=refresh_token. The response shape matches an initial code
// exchange. A used refresh token is invalidated, and a fresh one is
// returned alongside the new access token.
export async function refreshAccessToken(args: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<ExchangedToken> {
  const body = await postToTokenEndpoint({
    client_id: args.clientId,
    client_secret: args.clientSecret,
    grant_type: "refresh_token",
    refresh_token: args.refreshToken,
  });
  if (body.error || !body.access_token) {
    const message =
      body.error_description ??
      body.error ??
      "GitHub token refresh failed";
    if (body.error === "bad_refresh_token" || body.error === "invalid_grant") {
      throw new GithubRefreshTokenInvalidError(message);
    }
    throw ApiError.badRequest(message);
  }
  return toExchangedToken(body);
}

export type GithubUser = {
  id: string;
  login: string;
  type: "User" | "Organization";
};

export async function fetchAuthenticatedUser(
  accessToken: string,
): Promise<GithubUser> {
  const res = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!res.ok) {
    throw ApiError.badRequest(
      `Failed to load GitHub user (${res.status})`,
    );
  }
  const body = (await res.json()) as {
    id: number;
    login: string;
    type: string;
  };
  const type = body.type === "Organization" ? "Organization" : "User";
  return {
    id: String(body.id),
    login: body.login,
    type,
  };
}

export function buildCallbackRedirectUri(): string {
  return new URL("/api/v1/github/callback", env.VIBE_WEB_URL).toString();
}
