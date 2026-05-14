import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";

import { env } from "@/config/env";
import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { agents } from "@/lib/db/schema/agents";
import { apiKeys } from "@/lib/db/schema/api-keys";
import type { McpToolInfo } from "@/lib/validations/agent-schema";
import { TOOLS, listTools } from "@/server/mcp/tools";

import { findAgentById } from "./agent.repository";

const TOKEN_PREFIX = "vibe_";
const SECRET_BYTES = 32;
const PREFIX_PREVIEW_CHARS = TOKEN_PREFIX.length + 8;

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function generateToken(): { token: string; prefix: string } {
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  const token = `${TOKEN_PREFIX}${secret}`;
  return { token, prefix: token.slice(0, PREFIX_PREVIEW_CHARS) };
}

function knownToolNames(): Set<string> {
  return new Set(TOOLS.map((t) => t.name));
}

function assertTools(allowedTools: string[]): void {
  const known = knownToolNames();
  const unknown = allowedTools.filter((t) => !known.has(t));
  if (unknown.length > 0) {
    throw ApiError.badRequest(
      `Unknown MCP tool(s): ${unknown.join(", ")}`,
    );
  }
}

export function listAvailableMcpTools(): McpToolInfo[] {
  return listTools().map((t) => ({
    name: t.name,
    description: t.description,
  }));
}

export type McpInstallResult = {
  apiKeyPrefix: string;
  allowedTools: string[];
};

// Install MCP for an agent: revoke any prior key, mint a new one,
// persist the (plaintext) token + allowlist on the agent row, and
// link the api_keys row by id. The plaintext is needed at session-
// launch time to render the .mcp.json the spawned claude CLI reads;
// see src/lib/db/schema/agents.ts for the trade-off.
export async function installAgentMcp(
  agentId: string,
  ownerUserId: string,
  agentName: string,
  allowedTools: string[],
): Promise<McpInstallResult> {
  assertTools(allowedTools);

  const existing = await findAgentById(agentId);
  if (!existing) throw ApiError.notFound("Agent not found");

  const { token, prefix } = generateToken();
  const keyHash = hashToken(token);

  return db.transaction(async (tx) => {
    if (existing.mcpApiKeyId) {
      await tx
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(eq(apiKeys.id, existing.mcpApiKeyId));
    }

    const [keyRow] = await tx
      .insert(apiKeys)
      .values({
        userId: ownerUserId,
        name: `Agent: ${agentName}`,
        keyHash,
        prefix,
      })
      .returning();
    if (!keyRow) throw ApiError.internal("Failed to issue agent API key");

    await tx
      .update(agents)
      .set({
        mcpApiKeyId: keyRow.id,
        mcpToken: token,
        mcpAllowedTools: allowedTools,
        updatedAt: new Date(),
      })
      .where(eq(agents.id, agentId));

    return { apiKeyPrefix: keyRow.prefix, allowedTools };
  });
}

// Update the allowlist without rotating the token. Existing .mcp.json
// configs the launcher already wrote keep working; future tool/list
// responses immediately reflect the new set.
export async function updateAgentMcpTools(
  agentId: string,
  allowedTools: string[],
): Promise<McpInstallResult> {
  assertTools(allowedTools);

  const existing = await findAgentById(agentId);
  if (!existing) throw ApiError.notFound("Agent not found");
  if (!existing.mcpApiKeyId) {
    throw ApiError.unprocessable("MCP is not installed for this agent");
  }

  const [keyRow] = await db
    .select({ prefix: apiKeys.prefix })
    .from(apiKeys)
    .where(eq(apiKeys.id, existing.mcpApiKeyId))
    .limit(1);

  await db
    .update(agents)
    .set({ mcpAllowedTools: allowedTools, updatedAt: new Date() })
    .where(eq(agents.id, agentId));

  return {
    apiKeyPrefix: keyRow?.prefix ?? "",
    allowedTools,
  };
}

export async function uninstallAgentMcp(agentId: string): Promise<void> {
  const existing = await findAgentById(agentId);
  if (!existing) throw ApiError.notFound("Agent not found");
  if (!existing.mcpApiKeyId && !existing.mcpToken) return;

  await db.transaction(async (tx) => {
    if (existing.mcpApiKeyId) {
      await tx
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(eq(apiKeys.id, existing.mcpApiKeyId));
    }
    await tx
      .update(agents)
      .set({
        mcpApiKeyId: null,
        mcpToken: null,
        mcpAllowedTools: [],
        updatedAt: new Date(),
      })
      .where(eq(agents.id, agentId));
  });
}

export type RenderedMcpConfig = {
  mcpServers: {
    vibe: {
      type: "http";
      url: string;
      headers: {
        Authorization: string;
        "X-Vibe-Session-Id"?: string;
      };
    };
  };
};

// Per-request header that pins the MCP call to a specific vibe session
// so `get_current_session_context` can return its issue/project. The
// header is untrusted input: the MCP route still verifies the named
// session belongs to the agent backing the bearer token before honouring
// it. Omitting `sessionId` (e.g. agent-detail "copy mcp.json") renders a
// non-session-bound config that still works for everything except
// session-aware tools.
export function renderMcpConfig(args: {
  token: string;
  baseUrl: string;
  sessionId?: string;
}): RenderedMcpConfig {
  const trimmedBase = args.baseUrl.replace(/\/+$/, "");
  return {
    mcpServers: {
      vibe: {
        type: "http",
        url: `${trimmedBase}/api/v1/mcp`,
        headers: {
          Authorization: `Bearer ${args.token}`,
          ...(args.sessionId ? { "X-Vibe-Session-Id": args.sessionId } : {}),
        },
      },
    },
  };
}

// Render the agent's mcp.json with the plaintext bearer token. Used by
// the detail drawer's copy-to-clipboard action so the user can paste a
// drop-in config into another Claude CLI / Desktop install. Throws if
// MCP isn't installed for this agent — there is no token to render.
export async function getRenderedAgentMcpConfig(
  agentId: string,
): Promise<RenderedMcpConfig> {
  const row = await findAgentById(agentId);
  if (!row) throw ApiError.notFound("Agent not found");
  if (!row.mcpApiKeyId || !row.mcpToken) {
    throw ApiError.unprocessable("MCP is not installed for this agent");
  }
  const [keyRow] = await db
    .select({ revokedAt: apiKeys.revokedAt })
    .from(apiKeys)
    .where(eq(apiKeys.id, row.mcpApiKeyId))
    .limit(1);
  if (!keyRow || keyRow.revokedAt) {
    throw ApiError.unprocessable("MCP is not installed for this agent");
  }
  return renderMcpConfig({ token: row.mcpToken, baseUrl: env.VIBE_WEB_URL });
}
