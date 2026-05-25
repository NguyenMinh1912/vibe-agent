import "server-only";

import { z } from "zod";

import { ApiError } from "@/lib/api";
import { createLogger } from "@/server/log";
import { assertOutboundUrlAllowed } from "@/server/mcp-servers/client";

import type { OAuthMetadata } from "./types";

const log = createLogger("mcp-servers/oauth/discover");

const DISCOVERY_TIMEOUT_MS = 5_000;

// RFC 9728 Protected Resource Metadata — the relevant subset.
const ProtectedResourceMetadataSchema = z.object({
  resource: z.string().url().optional(),
  authorization_servers: z.array(z.string().url()).min(1),
});

// RFC 8414 Authorization Server Metadata — the relevant subset. The
// real document has dozens of fields; we only validate what we use.
const AuthorizationServerMetadataSchema = z.object({
  issuer: z.string().url().optional(),
  authorization_endpoint: z.string().url(),
  token_endpoint: z.string().url(),
  registration_endpoint: z.string().url().optional(),
  revocation_endpoint: z.string().url().optional(),
  scopes_supported: z.array(z.string()).optional(),
});

async function fetchJson<T>(url: URL, schema: z.ZodType<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url.toString(), {
      method: "GET",
      headers: { accept: "application/json" },
      signal: controller.signal,
      credentials: "omit",
    });
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Discovery request timed out after ${DISCOVERY_TIMEOUT_MS}ms`
        : err instanceof Error
          ? err.message
          : "Unknown fetch error";
    throw ApiError.unprocessable(
      `MCP OAuth discovery failed (${url.toString()}): ${message}`,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) {
    throw ApiError.unprocessable(
      `MCP OAuth discovery returned HTTP ${res.status} for ${url.toString()}`,
    );
  }
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    throw ApiError.unprocessable(
      `MCP OAuth discovery returned non-JSON for ${url.toString()}`,
    );
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw ApiError.unprocessable(
      `MCP OAuth discovery document at ${url.toString()} is missing required fields`,
    );
  }
  return parsed.data;
}

// Build the well-known protected-resource URL for a given MCP endpoint.
// The MCP spec says clients should probe the resource's well-known
// endpoint first; many MCP servers also surface the URL via
// `WWW-Authenticate: Bearer resource_metadata="..."` on a 401. We try
// the well-known path here; the 401 hint is followed in
// `discoverFromUnauthenticatedProbe` below.
function buildWellKnownResourceMetadataUrl(mcpUrl: URL): URL {
  const out = new URL(mcpUrl.toString());
  out.pathname = "/.well-known/oauth-protected-resource";
  out.search = "";
  out.hash = "";
  return out;
}

function buildWellKnownAsMetadataUrl(authServerUrl: URL): URL {
  // RFC 8414: the well-known doc lives at <issuer>/.well-known/
  // oauth-authorization-server. We accept the issuer with or without a
  // trailing slash.
  const base = authServerUrl.toString().replace(/\/+$/, "");
  return new URL(`${base}/.well-known/oauth-authorization-server`);
}

// Parse a `WWW-Authenticate: Bearer ...` header and return any
// `resource_metadata="..."` parameter it advertises.
export function extractResourceMetadataHint(
  authenticateHeader: string | null,
): string | null {
  if (!authenticateHeader) return null;
  const lower = authenticateHeader.toLowerCase();
  if (!lower.includes("bearer")) return null;
  const match = authenticateHeader.match(
    /resource_metadata\s*=\s*"([^"]+)"/i,
  );
  return match?.[1] ?? null;
}

export type DiscoverInput = {
  mcpUrl: string;
  resourceMetadataHint?: string | null;
};

export async function discoverMcpOAuthMetadata(
  input: DiscoverInput,
): Promise<OAuthMetadata> {
  const mcpUrl = assertOutboundUrlAllowed(input.mcpUrl);

  const resourceMetadataUrl = input.resourceMetadataHint
    ? assertOutboundUrlAllowed(input.resourceMetadataHint)
    : buildWellKnownResourceMetadataUrl(mcpUrl);
  log.debug("fetching protected resource metadata", {
    url: resourceMetadataUrl.toString(),
  });
  const prm = await fetchJson(
    resourceMetadataUrl,
    ProtectedResourceMetadataSchema,
  );

  // Pick the first advertised AS — the spec allows multiple but in
  // practice MCP servers only advertise one and the spec offers no
  // preference signal. If we later need fancier selection, this is
  // the place to make it negotiable.
  const authorizationServerRaw = prm.authorization_servers[0];
  if (!authorizationServerRaw) {
    throw ApiError.unprocessable(
      "MCP server's protected-resource metadata lists no authorization_servers",
    );
  }
  const authorizationServerUrl = assertOutboundUrlAllowed(
    authorizationServerRaw,
  );
  const asMetadataUrl = buildWellKnownAsMetadataUrl(authorizationServerUrl);
  log.debug("fetching authorization server metadata", {
    url: asMetadataUrl.toString(),
  });
  const asm = await fetchJson(
    asMetadataUrl,
    AuthorizationServerMetadataSchema,
  );

  // Re-validate every URL the AS handed us — discovery documents are
  // untrusted input, so we don't want a public MCP server convincing us
  // to POST tokens to a private IP.
  const authorizationEndpoint = assertOutboundUrlAllowed(
    asm.authorization_endpoint,
  ).toString();
  const tokenEndpoint = assertOutboundUrlAllowed(asm.token_endpoint).toString();
  const registrationEndpoint = asm.registration_endpoint
    ? assertOutboundUrlAllowed(asm.registration_endpoint).toString()
    : null;
  const revocationEndpoint = asm.revocation_endpoint
    ? assertOutboundUrlAllowed(asm.revocation_endpoint).toString()
    : null;

  return {
    resourceMetadataUrl: resourceMetadataUrl.toString(),
    authorizationServerUrl: authorizationServerUrl.toString(),
    authorizationEndpoint,
    tokenEndpoint,
    registrationEndpoint,
    revocationEndpoint,
    scopesSupported: asm.scopes_supported ?? null,
    resource: prm.resource ?? null,
  };
}
