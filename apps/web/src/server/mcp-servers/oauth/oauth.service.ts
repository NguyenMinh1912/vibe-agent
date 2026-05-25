import "server-only";

import { ApiError } from "@/lib/api";
import { createLogger } from "@/server/log";

import { clearMcpServerCache } from "../client";
import { findMcpServerById, updateMcpServer } from "../server.repository";

import { discoverMcpOAuthMetadata } from "./discover";
import { generatePkce } from "./pkce";
import { buildMcpOAuthRedirectUri } from "./redirect";
import { registerOAuthClient } from "./register";
import { buildMcpOAuthStatePayload, type McpOAuthStatePayload } from "./state";
import {
  encryptOAuthClient,
  encryptOAuthTokens,
  readOAuthClient,
  readOAuthMetadata,
} from "./tokens";
import { exchangeAuthorizationCode } from "./exchange";
import { OAuthMetadataSchema, type OAuthMetadata } from "./types";

const log = createLogger("mcp-servers/oauth");

export type StartOAuthFlowResult = {
  authorizationUrl: string;
  statePayload: McpOAuthStatePayload;
};

// Prepare an MCP server for OAuth: ensure metadata is discovered + a
// client is registered, mint PKCE + state, return the AS authorize URL
// for the caller to redirect/open. The state payload is signed by the
// caller (route handler) into the response cookie.
export async function startMcpOAuthFlow(args: {
  serverId: string;
  userId: string;
  returnTo: string;
}): Promise<StartOAuthFlowResult> {
  const row = await findMcpServerById(args.serverId);
  if (!row) throw ApiError.notFound("MCP server not found");
  if (row.ownerUserId !== args.userId) {
    throw ApiError.forbidden("You do not own this MCP server");
  }

  const redirectUri = buildMcpOAuthRedirectUri();

  let metadata: OAuthMetadata | null = readOAuthMetadata(row);
  if (!metadata) {
    metadata = await discoverMcpOAuthMetadata({ mcpUrl: row.url });
    log.info("discovered OAuth metadata", {
      serverId: row.id,
      authorizationServer: metadata.authorizationServerUrl,
    });
  }

  let client = readOAuthClient(row);
  if (!client) {
    client = await registerOAuthClient({ metadata, redirectUri });
    log.info("registered OAuth client", {
      serverId: row.id,
      clientId: client.clientId,
    });
  }

  await updateMcpServer(row.id, {
    authKind: "oauth",
    oauthMetadata: OAuthMetadataSchema.parse(metadata),
    oauthClientEncrypted: encryptOAuthClient(client),
  });

  const { codeVerifier, codeChallenge } = generatePkce();
  const { payload } = buildMcpOAuthStatePayload({
    serverId: row.id,
    userId: args.userId,
    codeVerifier,
    returnTo: args.returnTo,
  });

  const authorizationUrl = new URL(metadata.authorizationEndpoint);
  authorizationUrl.searchParams.set("response_type", "code");
  authorizationUrl.searchParams.set("client_id", client.clientId);
  authorizationUrl.searchParams.set("redirect_uri", redirectUri);
  authorizationUrl.searchParams.set("code_challenge", codeChallenge);
  authorizationUrl.searchParams.set("code_challenge_method", "S256");
  authorizationUrl.searchParams.set("state", payload.csrf);
  // Per RFC 8707, when a `resource` URL is advertised in the protected
  // resource metadata we should bind tokens to it. Many ASes ignore the
  // parameter; conformant ones use it to audience-restrict the token.
  if (metadata.resource) {
    authorizationUrl.searchParams.set("resource", metadata.resource);
  }
  if (metadata.scopesSupported && metadata.scopesSupported.length > 0) {
    authorizationUrl.searchParams.set(
      "scope",
      metadata.scopesSupported.join(" "),
    );
  }

  return {
    authorizationUrl: authorizationUrl.toString(),
    statePayload: payload,
  };
}

export type CompleteOAuthFlowResult = {
  serverId: string;
  returnTo: string;
};

export async function completeMcpOAuthFlow(args: {
  statePayload: McpOAuthStatePayload;
  code: string;
}): Promise<CompleteOAuthFlowResult> {
  const row = await findMcpServerById(args.statePayload.serverId);
  if (!row) throw ApiError.notFound("MCP server not found");
  if (row.ownerUserId !== args.statePayload.userId) {
    throw ApiError.forbidden("OAuth state user mismatch");
  }
  const metadata = readOAuthMetadata(row);
  const client = readOAuthClient(row);
  if (!metadata || !client) {
    throw ApiError.unprocessable(
      "OAuth metadata or client missing — please restart the connect flow.",
    );
  }
  const tokens = await exchangeAuthorizationCode({
    metadata,
    client,
    code: args.code,
    codeVerifier: args.statePayload.codeVerifier,
    redirectUri: buildMcpOAuthRedirectUri(),
  });
  await updateMcpServer(row.id, {
    authKind: "oauth",
    oauthTokensEncrypted: encryptOAuthTokens(tokens),
    oauthConnectedAt: new Date(),
  });
  clearMcpServerCache(row.id);
  log.info("oauth connected", {
    serverId: row.id,
    scope: tokens.scope ?? undefined,
  });
  return {
    serverId: row.id,
    returnTo: args.statePayload.returnTo,
  };
}

export async function disconnectMcpOAuth(args: {
  serverId: string;
  userId: string;
}): Promise<void> {
  const row = await findMcpServerById(args.serverId);
  if (!row) throw ApiError.notFound("MCP server not found");
  if (row.ownerUserId !== args.userId) {
    throw ApiError.forbidden("You do not own this MCP server");
  }
  await updateMcpServer(row.id, {
    // Keep authKind on 'oauth' so the UI shows "Disconnected — Reconnect"
    // rather than flipping back to the header form. The user can switch
    // kinds explicitly via the segmented control if they want.
    oauthTokensEncrypted: null,
    oauthConnectedAt: null,
    oauthConnectedSubject: null,
  });
  clearMcpServerCache(row.id);
  log.info("oauth disconnected", { serverId: row.id });
}
