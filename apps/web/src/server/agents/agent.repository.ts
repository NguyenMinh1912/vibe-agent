import "server-only";

import { count, desc, eq, inArray, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import { agents, type Agent, type NewAgent } from "@/lib/db/schema/agents";
import {
  aiProviders,
  type AiProvider,
} from "@/lib/db/schema/ai-providers";

export async function listAgentsPage({
  page,
  pageSize,
}: {
  page: number;
  pageSize: number;
}): Promise<{ items: Agent[]; total: number }> {
  const offset = (page - 1) * pageSize;
  const [items, totalRows] = await Promise.all([
    db
      .select()
      .from(agents)
      .orderBy(desc(agents.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ value: count() }).from(agents),
  ]);
  return { items, total: totalRows[0]?.value ?? 0 };
}

// Agents that belong to a single provider, newest first. Backs the
// provider detail page (VIBE-384) where agents are managed per provider.
export async function listAgentsByProviderId(
  providerId: string,
): Promise<Agent[]> {
  return db
    .select()
    .from(agents)
    .where(eq(agents.aiProviderId, providerId))
    .orderBy(desc(agents.createdAt));
}

// Full workspace agent list (newest first, defensively capped) for
// rendering the team roster into an agent's system prompt at launch.
// Agents still read `list_agents` for the authoritative, paginated view.
export async function listAllAgents(): Promise<Agent[]> {
  return db.select().from(agents).orderBy(desc(agents.createdAt)).limit(200);
}

export async function findAgentById(id: string): Promise<Agent | null> {
  const [row] = await db
    .select()
    .from(agents)
    .where(eq(agents.id, id))
    .limit(1);
  return row ?? null;
}

export type AgentWithProvider = Agent & { provider: AiProvider };

// Used by the PTY runner so it can read the provider's claudeConfigDir
// in a single round-trip instead of two.
export async function findAgentWithProviderById(
  id: string,
): Promise<AgentWithProvider | null> {
  const [row] = await db
    .select({ agent: agents, provider: aiProviders })
    .from(agents)
    .innerJoin(aiProviders, eq(agents.aiProviderId, aiProviders.id))
    .where(eq(agents.id, id))
    .limit(1);
  if (!row) return null;
  return { ...row.agent, provider: row.provider };
}

// Resolve agent ids (the authoritative path for `[@Name](agent:<id>)`
// mention tokens). Order of the result is unspecified; callers index by id.
export async function findAgentsByIds(ids: string[]): Promise<Agent[]> {
  if (ids.length === 0) return [];
  return db.select().from(agents).where(inArray(agents.id, ids));
}

// Look up agents by legacy mention handles (case-insensitive). Used by the
// comment @mention trigger to resolve the older bare `@<handle>` tokens.
// Handles are slugs (whitespace collapsed to dashes), so we compare against
// the slugified agent name rather than the raw name — otherwise an agent
// named "Software Engineer" (mentioned as `@Software-Engineer`) never
// matches. Keep this in sync with `agentMentionHandle` in
// `@/lib/comments/mentions`.
export async function findAgentsByNames(handles: string[]): Promise<Agent[]> {
  if (handles.length === 0) return [];
  const lowered = handles.map((h) => h.toLowerCase());
  return db
    .select()
    .from(agents)
    .where(
      inArray(sql`lower(regexp_replace(${agents.name}, '\s+', '-', 'g'))`, lowered),
    );
}

export async function insertAgent(data: NewAgent): Promise<Agent> {
  const [row] = await db.insert(agents).values(data).returning();
  if (!row) throw new Error("Failed to insert agent");
  return row;
}

export async function updateAgent(
  id: string,
  patch: Partial<NewAgent>,
): Promise<Agent | null> {
  const [row] = await db
    .update(agents)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(agents.id, id))
    .returning();
  return row ?? null;
}

export async function deleteAgent(id: string): Promise<boolean> {
  const rows = await db
    .delete(agents)
    .where(eq(agents.id, id))
    .returning({ id: agents.id });
  return rows.length > 0;
}
