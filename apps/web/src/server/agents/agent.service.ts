import "server-only";

import { eq } from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import type { Agent } from "@/lib/db/schema/agents";
import { apiKeys } from "@/lib/db/schema/api-keys";
import type {
  AgentDTO,
  AgentExecutionMode,
  CliPermissionMode,
  AgentMcpDTO,
  CloneAgentInput,
  CreateAgentInput,
  ListAgentsQuery,
  UpdateAgentInput,
} from "@/lib/validations/agent-schema";
import { findProviderById } from "@/server/ai-providers/ai-provider.repository";

import {
  deleteAgent as deleteAgentRow,
  findAgentById,
  insertAgent,
  listAgentsByProviderId,
  listAgentsPage,
  updateAgent as updateAgentRow,
} from "./agent.repository";
import { installAgentMcp } from "./mcp.service";

async function buildMcpDTO(row: Agent): Promise<AgentMcpDTO> {
  if (!row.mcpApiKeyId) {
    return { enabled: false, allowedTools: [], apiKeyPrefix: null };
  }
  const [keyRow] = await db
    .select({ prefix: apiKeys.prefix, revokedAt: apiKeys.revokedAt })
    .from(apiKeys)
    .where(eq(apiKeys.id, row.mcpApiKeyId))
    .limit(1);
  // A revoked or missing key means the link is dead — treat the agent
  // as not-installed so the UI offers a fresh install rather than a
  // misleading "enabled" badge.
  if (!keyRow || keyRow.revokedAt) {
    return { enabled: false, allowedTools: [], apiKeyPrefix: null };
  }
  return {
    enabled: true,
    allowedTools: row.mcpAllowedTools ?? [],
    apiKeyPrefix: keyRow.prefix,
  };
}

async function toAgentDTO(row: Agent): Promise<AgentDTO> {
  const mcp = await buildMcpDTO(row);
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? null,
    icon: row.icon ?? null,
    aiProviderId: row.aiProviderId,
    model: row.model,
    executionMode: row.executionMode as AgentExecutionMode,
    runtime: row.runtime,
    cliPermissionMode: (row.cliPermissionMode as CliPermissionMode) ?? null,
    promptTemplate: row.promptTemplate,
    systemPromptTemplate: row.systemPromptTemplate ?? null,
    mcp,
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
  const dtos = await Promise.all(items.map(toAgentDTO));
  return {
    items: dtos,
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

// All agents belonging to one provider, mapped to DTOs. Backs the
// provider detail page (VIBE-384).
export async function listAgentsByProvider(
  providerId: string,
): Promise<AgentDTO[]> {
  const rows = await listAgentsByProviderId(providerId);
  return Promise.all(rows.map(toAgentDTO));
}

export async function getAgentById(id: string): Promise<AgentDTO> {
  const row = await findAgentById(id);
  if (!row) throw ApiError.notFound("Agent not found");
  return toAgentDTO(row);
}

export async function createAgent(
  input: CreateAgentInput,
  ownerUserId: string,
): Promise<AgentDTO> {
  await assertModelBelongsToProvider(input.aiProviderId, input.model);
  const row = await insertAgent({
    name: input.name,
    description: input.description ?? null,
    icon: input.icon ?? null,
    aiProviderId: input.aiProviderId,
    model: input.model,
    executionMode: input.executionMode,
    runtime: input.runtime ?? "sdk",
    cliPermissionMode: input.cliPermissionMode ?? null,
    promptTemplate: input.promptTemplate ?? "",
    systemPromptTemplate: input.systemPromptTemplate ?? null,
  });

  // Optional one-shot MCP install. We do it after insert (rather than
  // in the same INSERT) so the api_keys row can FK back to the agent
  // owner cleanly and so the install path stays unified with the
  // dedicated /agents/:id/mcp endpoint.
  if (input.mcpAllowedTools && input.mcpAllowedTools.length > 0) {
    await installAgentMcp(row.id, ownerUserId, row.name, input.mcpAllowedTools);
    const refreshed = await findAgentById(row.id);
    if (refreshed) return toAgentDTO(refreshed);
  }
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

// Duplicate an agent with a fresh name. Copies the core config (icon,
// provider, model, mode, prompt). If the source has MCP installed, MCP is
// installed for the clone too — that mints a brand-new bearer token, so the
// original token is unaffected.
export async function cloneAgent(
  sourceId: string,
  input: CloneAgentInput,
  ownerUserId: string,
): Promise<AgentDTO> {
  const source = await findAgentById(sourceId);
  if (!source) throw ApiError.notFound("Agent not found");

  const created = await insertAgent({
    name: input.name,
    description: source.description,
    icon: source.icon,
    aiProviderId: source.aiProviderId,
    model: source.model,
    executionMode: source.executionMode,
    runtime: source.runtime,
    cliPermissionMode: source.cliPermissionMode,
    promptTemplate: source.promptTemplate,
    systemPromptTemplate: source.systemPromptTemplate,
  });

  if (source.mcpApiKeyId && source.mcpAllowedTools.length > 0) {
    await installAgentMcp(
      created.id,
      ownerUserId,
      created.name,
      source.mcpAllowedTools,
    );
    const refreshed = await findAgentById(created.id);
    if (refreshed) return toAgentDTO(refreshed);
  }

  return toAgentDTO(created);
}
