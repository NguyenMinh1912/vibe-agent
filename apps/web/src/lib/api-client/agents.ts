import type {
  AgentDTO,
  CloneAgentInput,
  CreateAgentInput,
  ListAgentsQuery,
  McpInstallInput,
  McpToolInfo,
  RenderedMcpConfigDTO,
  UpdateAgentInput,
} from "@/lib/validations/agent-schema";

import { apiFetch } from "./fetch";

export function listAgentsRequest(
  query: Partial<ListAgentsQuery> = {},
): Promise<AgentDTO[]> {
  const params = new URLSearchParams();
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const qs = params.toString();
  return apiFetch<AgentDTO[]>(`/api/v1/agents${qs ? `?${qs}` : ""}`, {
    method: "GET",
  });
}

export function getAgentRequest(id: string): Promise<AgentDTO> {
  return apiFetch<AgentDTO>(`/api/v1/agents/${id}`, { method: "GET" });
}

export function createAgentRequest(
  input: CreateAgentInput,
): Promise<AgentDTO> {
  return apiFetch<AgentDTO>("/api/v1/agents", {
    method: "POST",
    json: input,
  });
}

export function updateAgentRequest(
  id: string,
  patch: UpdateAgentInput,
): Promise<AgentDTO> {
  return apiFetch<AgentDTO>(`/api/v1/agents/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteAgentRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/agents/${id}`, { method: "DELETE" });
}

export function cloneAgentRequest(
  id: string,
  input: CloneAgentInput,
): Promise<AgentDTO> {
  return apiFetch<AgentDTO>(`/api/v1/agents/${id}/clone`, {
    method: "POST",
    json: input,
  });
}

export function listMcpToolsRequest(): Promise<McpToolInfo[]> {
  return apiFetch<McpToolInfo[]>("/api/v1/mcp/tools", { method: "GET" });
}

export function installAgentMcpRequest(
  id: string,
  input: McpInstallInput,
): Promise<AgentDTO> {
  return apiFetch<AgentDTO>(`/api/v1/agents/${id}/mcp`, {
    method: "POST",
    json: input,
  });
}

export function updateAgentMcpRequest(
  id: string,
  input: McpInstallInput,
): Promise<AgentDTO> {
  return apiFetch<AgentDTO>(`/api/v1/agents/${id}/mcp`, {
    method: "PATCH",
    json: input,
  });
}

export function uninstallAgentMcpRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/agents/${id}/mcp`, { method: "DELETE" });
}

export function getAgentMcpConfigRequest(
  id: string,
): Promise<RenderedMcpConfigDTO> {
  return apiFetch<RenderedMcpConfigDTO>(`/api/v1/agents/${id}/mcp/config`, {
    method: "GET",
  });
}
