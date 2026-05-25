import "server-only";

import { z } from "zod";

// Discovered Authorization Server metadata, persisted on
// mcp_servers.oauth_metadata. Only the fields we actually consume are
// modelled here — RFC 8414 / RFC 9728 documents are much larger but we
// don't need the rest.
export const OAuthMetadataSchema = z.object({
  resourceMetadataUrl: z.string().url(),
  authorizationServerUrl: z.string().url(),
  authorizationEndpoint: z.string().url(),
  tokenEndpoint: z.string().url(),
  registrationEndpoint: z.string().url().nullable().optional(),
  revocationEndpoint: z.string().url().nullable().optional(),
  scopesSupported: z.array(z.string()).nullable().optional(),
  resource: z.string().url().nullable().optional(),
});
export type OAuthMetadata = z.infer<typeof OAuthMetadataSchema>;

export const OAuthClientSchema = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1).nullable().optional(),
});
export type OAuthClient = z.infer<typeof OAuthClientSchema>;

export const OAuthTokensSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).nullable().optional(),
  tokenType: z.string().min(1).default("Bearer"),
  scope: z.string().nullable().optional(),
  // ISO 8601 timestamp the access token expires at. Stored as string so
  // the JSON envelope round-trips cleanly through JSONB without Date
  // coercion surprises.
  expiresAt: z.string().nullable().optional(),
});
export type OAuthTokens = z.infer<typeof OAuthTokensSchema>;
