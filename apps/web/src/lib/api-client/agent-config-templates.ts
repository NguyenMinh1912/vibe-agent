import type {
  AgentConfigTemplateDTO,
  CreateAgentConfigTemplateInput,
  UpdateAgentConfigTemplateInput,
} from "@/lib/validations/agent-schema";

import { apiFetch } from "./fetch";

export function listAgentConfigTemplatesRequest(): Promise<AgentConfigTemplateDTO[]> {
  return apiFetch<AgentConfigTemplateDTO[]>("/api/v1/agent-config-templates", {
    method: "GET",
  });
}

export function getAgentConfigTemplateRequest(id: string): Promise<AgentConfigTemplateDTO> {
  return apiFetch<AgentConfigTemplateDTO>(`/api/v1/agent-config-templates/${id}`, {
    method: "GET",
  });
}

export function createAgentConfigTemplateRequest(
  input: CreateAgentConfigTemplateInput,
): Promise<AgentConfigTemplateDTO> {
  return apiFetch<AgentConfigTemplateDTO>("/api/v1/agent-config-templates", {
    method: "POST",
    json: input,
  });
}

export function updateAgentConfigTemplateRequest(
  id: string,
  patch: UpdateAgentConfigTemplateInput,
): Promise<AgentConfigTemplateDTO> {
  return apiFetch<AgentConfigTemplateDTO>(`/api/v1/agent-config-templates/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteAgentConfigTemplateRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/agent-config-templates/${id}`, {
    method: "DELETE",
  });
}
