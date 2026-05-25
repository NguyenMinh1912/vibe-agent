import "server-only";

import { ApiError } from "@/lib/api";
import type { McpServer } from "@/lib/db/schema/mcp-servers";
import { createLogger } from "@/server/log";

import {
  decryptJson,
  encryptJson,
  isEncryptedBlob,
  type EncryptedBlob,
} from "../secret";
import { findMcpServerById, updateMcpServer } from "../server.repository";

import {
  exchangeRefreshToken,
  OAuthRefreshInvalidError,
} from "./exchange";
import {
  OAuthClientSchema,
  OAuthMetadataSchema,
  OAuthTokensSchema,
  type OAuthClient,
  type OAuthMetadata,
  type OAuthTokens,
} from "./types";

const log = createLogger("mcp-servers/oauth/tokens");

// Refresh proactively when the access token is within this window of
// expiry. 60s matches the GitHub helper and gives the refresh round-trip
// some slack even on slow networks.
const REFRESH_LEEWAY_MS = 60_000;

// Single-flight dedupe so a hot agent making 10 parallel tool calls
// doesn't trigger 10 concurrent refreshes. Keyed by server id; entries
// are cleared as soon as the inner promise resolves/rejects.
const inFlightRefreshes = new Map<string, Promise<OAuthTokens>>();

export class OAuthNotConnectedError extends Error {
  constructor(message = "MCP server is not connected via OAuth") {
    super(message);
    this.name = "OAuthNotConnectedError";
  }
}

export class OAuthTokenExpiredError extends Error {
  constructor(message = "MCP OAuth token expired and could not be refreshed") {
    super(message);
    this.name = "OAuthTokenExpiredError";
  }
}

export function readOAuthMetadata(row: McpServer): OAuthMetadata | null {
  if (row.oauthMetadata === null || row.oauthMetadata === undefined) {
    return null;
  }
  const parsed = OAuthMetadataSchema.safeParse(row.oauthMetadata);
  if (!parsed.success) return null;
  return parsed.data;
}

export function readOAuthClient(row: McpServer): OAuthClient | null {
  if (!isEncryptedBlob(row.oauthClientEncrypted)) return null;
  const raw = decryptJson(row.oauthClientEncrypted as EncryptedBlob);
  const parsed = OAuthClientSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data;
}

export function readOAuthTokens(row: McpServer): OAuthTokens | null {
  if (!isEncryptedBlob(row.oauthTokensEncrypted)) return null;
  const raw = decryptJson(row.oauthTokensEncrypted as EncryptedBlob);
  const parsed = OAuthTokensSchema.safeParse(raw);
  if (!parsed.success) return null;
  return parsed.data;
}

export function encryptOAuthClient(client: OAuthClient): EncryptedBlob {
  return encryptJson(OAuthClientSchema.parse(client));
}

export function encryptOAuthTokens(tokens: OAuthTokens): EncryptedBlob {
  return encryptJson(OAuthTokensSchema.parse(tokens));
}

function isExpired(tokens: OAuthTokens): boolean {
  if (!tokens.expiresAt) return false;
  const expiresAtMs = Date.parse(tokens.expiresAt);
  if (Number.isNaN(expiresAtMs)) return false;
  return Date.now() + REFRESH_LEEWAY_MS >= expiresAtMs;
}

async function refreshAndStore(args: {
  serverId: string;
  metadata: OAuthMetadata;
  client: OAuthClient;
  tokens: OAuthTokens;
}): Promise<OAuthTokens> {
  if (!args.tokens.refreshToken) {
    throw new OAuthTokenExpiredError(
      "MCP OAuth access token expired and no refresh token is stored — please reconnect.",
    );
  }
  try {
    const next = await exchangeRefreshToken({
      metadata: args.metadata,
      client: args.client,
      refreshToken: args.tokens.refreshToken,
    });
    await updateMcpServer(args.serverId, {
      oauthTokensEncrypted: encryptOAuthTokens(next),
    });
    log.info("oauth token refreshed", { serverId: args.serverId });
    return next;
  } catch (err) {
    if (err instanceof OAuthRefreshInvalidError) {
      // Invalid grant: refresh token is dead. Wipe the stored tokens so
      // the UI shows the "Reconnect" state instead of letting an agent
      // keep retrying with a doomed token.
      await updateMcpServer(args.serverId, {
        oauthTokensEncrypted: null,
        oauthConnectedAt: null,
        oauthConnectedSubject: null,
      });
      log.warn("oauth refresh rejected — cleared stored tokens", {
        serverId: args.serverId,
        error: err.message,
      });
      throw new OAuthTokenExpiredError(
        `Refresh token rejected by authorization server: ${err.message}. Please reconnect.`,
      );
    }
    throw err;
  }
}

// Public: returns a guaranteed-non-expired access token for the given
// server, refreshing once on demand. Throws a typed error the API layer
// can translate to a 422 "reconnect required" when the refresh fails.
export async function getValidAccessToken(serverId: string): Promise<string> {
  const inFlight = inFlightRefreshes.get(serverId);
  if (inFlight) {
    const tokens = await inFlight;
    return tokens.accessToken;
  }

  const row = await findMcpServerById(serverId);
  if (!row) throw ApiError.notFound("MCP server not found");
  if (row.authKind !== "oauth") {
    throw new OAuthNotConnectedError(
      "MCP server is not configured for OAuth",
    );
  }
  const metadata = readOAuthMetadata(row);
  const client = readOAuthClient(row);
  const tokens = readOAuthTokens(row);
  if (!metadata || !client || !tokens) {
    throw new OAuthNotConnectedError();
  }

  if (!isExpired(tokens)) return tokens.accessToken;

  const refresh = refreshAndStore({
    serverId,
    metadata,
    client,
    tokens,
  }).finally(() => {
    inFlightRefreshes.delete(serverId);
  });
  inFlightRefreshes.set(serverId, refresh);
  const next = await refresh;
  return next.accessToken;
}

// Mark a token as needing refresh on the next call. Used when an
// upstream MCP request comes back with 401 — the access token may have
// been revoked or expired earlier than `expires_in` claimed.
export async function invalidateAccessToken(serverId: string): Promise<void> {
  const row = await findMcpServerById(serverId);
  if (!row) return;
  const tokens = readOAuthTokens(row);
  if (!tokens) return;
  // Set expiresAt to "right now" so the next getValidAccessToken call
  // triggers a refresh. We can't just clear the access token because
  // refresh is async and we want the caller to block on it cleanly.
  const next: OAuthTokens = {
    ...tokens,
    expiresAt: new Date(0).toISOString(),
  };
  await updateMcpServer(serverId, {
    oauthTokensEncrypted: encryptOAuthTokens(next),
  });
}
