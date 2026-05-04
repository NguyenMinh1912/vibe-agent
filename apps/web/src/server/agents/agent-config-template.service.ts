import "server-only";

import { ApiError } from "@/lib/api";
import type {
  AgentConfigTemplateDTO,
  CreateAgentConfigTemplateInput,
  UpdateAgentConfigTemplateInput,
} from "@/lib/validations/agent-schema";
import type { AgentConfigTemplate } from "@/lib/db/schema/agents";

import {
  deleteAgentConfigTemplate,
  findAgentConfigTemplateById,
  insertAgentConfigTemplate,
  listAgentConfigTemplates,
  updateAgentConfigTemplate,
} from "./agent-config-template.repository";

function toAgentConfigTemplateDTO(row: AgentConfigTemplate): AgentConfigTemplateDTO {
  return {
    id: row.id,
    name: row.name,
    promptTemplate: row.promptTemplate,
    model: row.model,
    mcpAllowedTools: row.mcpAllowedTools ?? [],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listAgentConfigTemplateService(): Promise<AgentConfigTemplateDTO[]> {
  const rows = await listAgentConfigTemplates();
  return rows.map(toAgentConfigTemplateDTO);
}

export async function getAgentConfigTemplateById(id: string): Promise<AgentConfigTemplateDTO> {
  const row = await findAgentConfigTemplateById(id);
  if (!row) throw ApiError.notFound("Agent config template not found");
  return toAgentConfigTemplateDTO(row);
}

export async function createAgentConfigTemplate(
  input: CreateAgentConfigTemplateInput,
): Promise<AgentConfigTemplateDTO> {
  const row = await insertAgentConfigTemplate({
    name: input.name,
    promptTemplate: input.promptTemplate ?? "",
    model: input.model,
    mcpAllowedTools: input.mcpAllowedTools ?? [],
  });
  return toAgentConfigTemplateDTO(row);
}

export async function updateAgentConfigTemplateById(
  id: string,
  input: UpdateAgentConfigTemplateInput,
): Promise<AgentConfigTemplateDTO> {
  const row = await updateAgentConfigTemplate(id, {
    ...(input.name !== undefined ? { name: input.name } : {}),
    ...(input.promptTemplate !== undefined ? { promptTemplate: input.promptTemplate } : {}),
    ...(input.model !== undefined ? { model: input.model } : {}),
    ...(input.mcpAllowedTools !== undefined ? { mcpAllowedTools: input.mcpAllowedTools } : {}),
  });
  if (!row) throw ApiError.notFound("Agent config template not found");
  return toAgentConfigTemplateDTO(row);
}

export async function deleteAgentConfigTemplateById(id: string): Promise<void> {
  const ok = await deleteAgentConfigTemplate(id);
  if (!ok) throw ApiError.notFound("Agent config template not found");
}
