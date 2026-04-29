import "server-only";

import { and, asc, eq, isNull } from "drizzle-orm";

import { db } from "@/lib/db";
import { agents } from "@/lib/db/schema/agents";
import {
  apiKeys,
  type ApiKey,
  type NewApiKey,
} from "@/lib/db/schema/api-keys";

export async function insertApiKey(data: NewApiKey): Promise<ApiKey> {
  const [row] = await db.insert(apiKeys).values(data).returning();
  if (!row) throw new Error("Failed to insert api key");
  return row;
}

export async function findActiveApiKeyByHash(
  keyHash: string,
): Promise<ApiKey | null> {
  const [row] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)))
    .limit(1);
  return row ?? null;
}

export async function listApiKeysByUser(userId: string): Promise<ApiKey[]> {
  return db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(asc(apiKeys.createdAt));
}

export async function findApiKeyByIdForUser(
  id: string,
  userId: string,
): Promise<ApiKey | null> {
  const [row] = await db
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
    .limit(1);
  return row ?? null;
}

export async function revokeApiKey(
  id: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(apiKeys.id, id),
        eq(apiKeys.userId, userId),
        isNull(apiKeys.revokedAt),
      ),
    )
    .returning({ id: apiKeys.id });
  return rows.length > 0;
}

export async function touchApiKey(id: string): Promise<void> {
  await db
    .update(apiKeys)
    .set({ lastUsedAt: new Date() })
    .where(eq(apiKeys.id, id));
}

// Look up the agent (if any) whose MCP token is backed by this api_keys
// row. Used by resolveApiKeySession to attach allowedTools to the actor
// so the MCP server can scope tools/list and tools/call per agent.
export async function findAgentByMcpApiKeyId(
  apiKeyId: string,
): Promise<{ id: string; allowedTools: string[] } | null> {
  const [row] = await db
    .select({
      id: agents.id,
      allowedTools: agents.mcpAllowedTools,
    })
    .from(agents)
    .where(eq(agents.mcpApiKeyId, apiKeyId))
    .limit(1);
  if (!row) return null;
  return { id: row.id, allowedTools: row.allowedTools ?? [] };
}
