import "server-only";

import { ApiError } from "@/lib/api";
import type { Agent } from "@/lib/db/schema/agents";
import type {
  AgentDTO,
  AgentExecutionMode,
  CreateAgentInput,
  ListAgentsQuery,
  UpdateAgentInput,
} from "@/lib/validations/agent-schema";
import type { AgentModel } from "@/lib/validations/session-schema";

import {
  deleteAgent as deleteAgentRow,
  findAgentById,
  insertAgent,
  listAgentsPage,
  updateAgent as updateAgentRow,
} from "./agent.repository";

function toAgentDTO(row: Agent): AgentDTO {
  return {
    id: row.id,
    name: row.name,
    model: row.model as AgentModel,
    executionMode: row.executionMode as AgentExecutionMode,
    promptTemplate: row.promptTemplate,
    claudeConfigDir: row.claudeConfigDir ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAgents(q: ListAgentsQuery): Promise<{
  items: AgentDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const { items, total } = await listAgentsPage(q);
  return {
    items: items.map(toAgentDTO),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function getAgentById(id: string): Promise<AgentDTO> {
  const row = await findAgentById(id);
  if (!row) throw ApiError.notFound("Agent not found");
  return toAgentDTO(row);
}

export async function createAgent(
  input: CreateAgentInput,
): Promise<AgentDTO> {
  const row = await insertAgent({
    name: input.name,
    model: input.model,
    executionMode: input.executionMode,
    promptTemplate: input.promptTemplate,
    claudeConfigDir: input.claudeConfigDir ?? null,
  });
  return toAgentDTO(row);
}

export async function updateAgent(
  id: string,
  patch: UpdateAgentInput,
): Promise<AgentDTO> {
  const row = await updateAgentRow(id, patch);
  if (!row) throw ApiError.notFound("Agent not found");
  return toAgentDTO(row);
}

export async function deleteAgent(id: string): Promise<void> {
  const ok = await deleteAgentRow(id);
  if (!ok) throw ApiError.notFound("Agent not found");
}
