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
import { findProviderById } from "@/server/ai-providers/ai-provider.repository";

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
    aiProviderId: row.aiProviderId,
    model: row.model,
    executionMode: row.executionMode as AgentExecutionMode,
    promptTemplate: row.promptTemplate,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

// Verify the chosen model belongs to the chosen provider. We don't keep a
// FK from agents → provider_models because models can be renamed/replaced
// freely; instead the API enforces consistency at write time.
async function assertModelBelongsToProvider(
  providerId: string,
  modelName: string,
): Promise<void> {
  const provider = await findProviderById(providerId);
  if (!provider) throw ApiError.unprocessable("AI provider not found");
  if (!provider.models.some((m) => m.name === modelName)) {
    throw ApiError.unprocessable(
      `Model "${modelName}" is not available on provider "${provider.name}"`,
    );
  }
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
  await assertModelBelongsToProvider(input.aiProviderId, input.model);
  const row = await insertAgent({
    name: input.name,
    aiProviderId: input.aiProviderId,
    model: input.model,
    executionMode: input.executionMode,
    promptTemplate: input.promptTemplate,
  });
  return toAgentDTO(row);
}

export async function updateAgent(
  id: string,
  patch: UpdateAgentInput,
): Promise<AgentDTO> {
  // If either provider or model is changing, verify the pair is valid.
  // Need the current row to know the *other* side of the pair.
  if (patch.aiProviderId !== undefined || patch.model !== undefined) {
    const existing = await findAgentById(id);
    if (!existing) throw ApiError.notFound("Agent not found");
    const providerId = patch.aiProviderId ?? existing.aiProviderId;
    const model = patch.model ?? existing.model;
    await assertModelBelongsToProvider(providerId, model);
  }

  const row = await updateAgentRow(id, patch);
  if (!row) throw ApiError.notFound("Agent not found");
  return toAgentDTO(row);
}

export async function deleteAgent(id: string): Promise<void> {
  const ok = await deleteAgentRow(id);
  if (!ok) throw ApiError.notFound("Agent not found");
}
