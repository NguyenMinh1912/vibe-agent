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

// Full workspace agent list (newest first, defensively capped) for
// rendering the roster into an orchestrator's system prompt. Orchestrators
// still read `list_agents` for the authoritative, paginated view.
export async function listAllAgents(): Promise<Agent[]> {
  return db
    .select()
    .from(agents)
    .orderBy(desc(agents.createdAt))
    .limit(200);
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

// Look up agents by mention handles (case-insensitive). Used by the
// comment @mention trigger to resolve `@<name>` tokens into agent rows.
export async function findAgentsByNames(names: string[]): Promise<Agent[]> {
  if (names.length === 0) return [];
  const lowered = names.map((n) => n.toLowerCase());
  return db
    .select()
    .from(agents)
    .where(inArray(sql`lower(${agents.name})`, lowered));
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
