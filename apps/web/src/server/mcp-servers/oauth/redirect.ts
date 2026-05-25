import "server-only";

import { env } from "@/config/env";

// Fixed redirect URI registered with every MCP authorization server.
// One URI keeps the security story simple (no per-tenant registration
// drift) and matches the pattern used by the GitHub OAuth helper.
export function buildMcpOAuthRedirectUri(): string {
  return new URL("/api/v1/mcp-servers/oauth/callback", env.VIBE_WEB_URL).toString();
}
