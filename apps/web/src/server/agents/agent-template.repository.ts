import "server-only";

import { and, asc, eq } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  agentTemplates,
  type AgentTemplate,
  type NewAgentTemplate,
} from "@/lib/db/schema/agents";

export async function listTemplatesByAgent(
  agentId: string,
): Promise<AgentTemplate[]> {
  return db
    .select()
    .from(agentTemplates)
    .where(eq(agentTemplates.agentId, agentId))
    .orderBy(asc(agentTemplates.createdAt));
}

export async function findTemplateById(
  id: string,
): Promise<AgentTemplate | null> {
  const [row] = await db
    .select()
    .from(agentTemplates)
    .where(eq(agentTemplates.id, id))
    .limit(1);
  return row ?? null;
}

export async function findTemplateByAgentAndName(
  agentId: string,
  name: string,
): Promise<AgentTemplate | null> {
  const [row] = await db
    .select()
    .from(agentTemplates)
    .where(
      and(
        eq(agentTemplates.agentId, agentId),
        eq(agentTemplates.name, name.toLowerCase()),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function insertAgentTemplate(
  data: NewAgentTemplate,
): Promise<AgentTemplate> {
  const [row] = await db.insert(agentTemplates).values(data).returning();
  if (!row) throw new Error("Failed to insert agent template");
  return row;
}

export async function updateAgentTemplate(
  id: string,
  patch: Partial<Pick<NewAgentTemplate, "name" | "promptTemplate">>,
): Promise<AgentTemplate | null> {
  const [row] = await db
    .update(agentTemplates)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(agentTemplates.id, id))
    .returning();
  return row ?? null;
}

export async function deleteAgentTemplate(id: string): Promise<boolean> {
  const rows = await db
    .delete(agentTemplates)
    .where(eq(agentTemplates.id, id))
    .returning({ id: agentTemplates.id });
  return rows.length > 0;
}
