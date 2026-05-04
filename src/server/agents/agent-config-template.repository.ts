import "server-only";

import { asc, desc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  agentConfigTemplates,
  type AgentConfigTemplate,
  type NewAgentConfigTemplate,
} from "@/lib/db/schema/agents";

export async function listAgentConfigTemplates(): Promise<AgentConfigTemplate[]> {
  return db
    .select()
    .from(agentConfigTemplates)
    .orderBy(asc(agentConfigTemplates.name), desc(agentConfigTemplates.createdAt));
}

export async function findAgentConfigTemplateById(
  id: string,
): Promise<AgentConfigTemplate | null> {
  const [row] = await db
    .select()
    .from(agentConfigTemplates)
    .where(eq(agentConfigTemplates.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertAgentConfigTemplate(
  data: NewAgentConfigTemplate,
): Promise<AgentConfigTemplate> {
  const [row] = await db.insert(agentConfigTemplates).values(data).returning();
  if (!row) throw new Error("Failed to insert agent config template");
  return row;
}

export async function updateAgentConfigTemplate(
  id: string,
  patch: Partial<Omit<NewAgentConfigTemplate, "id" | "createdAt">>,
): Promise<AgentConfigTemplate | null> {
  const [row] = await db
    .update(agentConfigTemplates)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(agentConfigTemplates.id, id))
    .returning();
  return row ?? null;
}

export async function deleteAgentConfigTemplate(id: string): Promise<boolean> {
  const rows = await db
    .delete(agentConfigTemplates)
    .where(eq(agentConfigTemplates.id, id))
    .returning({ id: agentConfigTemplates.id });
  return rows.length > 0;
}
