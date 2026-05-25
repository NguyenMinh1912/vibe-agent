import "server-only";

import { and, count, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  agentsMcpServers,
  mcpServers,
  type AgentMcpServer,
  type McpServer,
  type NewAgentMcpServer,
  type NewMcpServer,
} from "@/lib/db/schema/mcp-servers";

export async function listMcpServersPage({
  page,
  pageSize,
}: {
  page: number;
  pageSize: number;
}): Promise<{ items: McpServer[]; total: number }> {
  const offset = (page - 1) * pageSize;
  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(mcpServers)
      .orderBy(desc(mcpServers.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ value: count() }).from(mcpServers),
  ]);
  return { items, total: totalRows[0]?.value ?? 0 };
}

export async function listEnabledMcpServers(): Promise<McpServer[]> {
  return db
    .select()
    .from(mcpServers)
    .where(eq(mcpServers.enabled, true))
    .orderBy(desc(mcpServers.createdAt));
}

export async function findMcpServerById(
  id: string,
): Promise<McpServer | null> {
  const [row] = await db
    .select()
    .from(mcpServers)
    .where(eq(mcpServers.id, id))
    .limit(1);
  return row ?? null;
}

export async function findMcpServerBySlug(
  slug: string,
): Promise<McpServer | null> {
  const [row] = await db
    .select()
    .from(mcpServers)
    .where(eq(mcpServers.slug, slug))
    .limit(1);
  return row ?? null;
}

// Look up rows installed from one of the given catalog template ids
// for a specific owner. Used by the catalog endpoint to mark cards
// as "Installed" without exposing other users' rows.
export async function findMcpServersByOwnerTemplates(
  ownerUserId: string,
  templateIds: readonly string[],
): Promise<McpServer[]> {
  if (templateIds.length === 0) return [];
  return db
    .select()
    .from(mcpServers)
    .where(
      and(
        eq(mcpServers.ownerUserId, ownerUserId),
        inArray(mcpServers.templateId, templateIds as string[]),
      ),
    );
}

export async function insertMcpServer(data: NewMcpServer): Promise<McpServer> {
  const [row] = await db.insert(mcpServers).values(data).returning();
  if (!row) throw new Error("Failed to insert MCP server");
  return row;
}

export async function updateMcpServer(
  id: string,
  patch: Partial<NewMcpServer>,
): Promise<McpServer | null> {
  const [row] = await db
    .update(mcpServers)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(mcpServers.id, id))
    .returning();
  return row ?? null;
}

export async function deleteMcpServer(id: string): Promise<boolean> {
  const rows = await db
    .delete(mcpServers)
    .where(eq(mcpServers.id, id))
    .returning({ id: mcpServers.id });
  return rows.length > 0;
}

// ----- agents_mcp_servers -----

export async function listAgentMcpServerLinks(
  agentId: string,
): Promise<AgentMcpServer[]> {
  return db
    .select()
    .from(agentsMcpServers)
    .where(eq(agentsMcpServers.agentId, agentId));
}

export async function findAgentMcpServerLink(
  agentId: string,
  serverId: string,
): Promise<AgentMcpServer | null> {
  const [row] = await db
    .select()
    .from(agentsMcpServers)
    .where(
      and(
        eq(agentsMcpServers.agentId, agentId),
        eq(agentsMcpServers.serverId, serverId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function upsertAgentMcpServerLink(
  data: NewAgentMcpServer,
): Promise<AgentMcpServer> {
  const [row] = await db
    .insert(agentsMcpServers)
    .values(data)
    .onConflictDoUpdate({
      target: [agentsMcpServers.agentId, agentsMcpServers.serverId],
      set: {
        allowedTools: data.allowedTools,
        updatedAt: new Date(),
      },
    })
    .returning();
  if (!row) throw new Error("Failed to upsert agent MCP server link");
  return row;
}

export async function deleteAgentMcpServerLink(
  agentId: string,
  serverId: string,
): Promise<boolean> {
  const rows = await db
    .delete(agentsMcpServers)
    .where(
      and(
        eq(agentsMcpServers.agentId, agentId),
        eq(agentsMcpServers.serverId, serverId),
      ),
    )
    .returning({ agentId: agentsMcpServers.agentId });
  return rows.length > 0;
}
