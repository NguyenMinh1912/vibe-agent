import type { McpCatalogEntryDTO } from "@/lib/mcp-server-catalog";
import type {
  AgentMcpServerDTO,
  CreateMcpServerInput,
  InstallMcpServerInput,
  InstallMcpServerResult,
  ListMcpServersQuery,
  McpServerDTO,
  McpServerToolInfo,
  McpServerWithHeadersDTO,
  SetAgentMcpServerToolsInput,
  TestMcpServerConnectionInput,
  TestMcpServerConnectionResult,
  UpdateMcpServerInput,
} from "@/lib/validations/mcp-server-schema";

import { apiFetch } from "./fetch";

export function listMcpServerCatalogRequest(): Promise<McpCatalogEntryDTO[]> {
  return apiFetch<McpCatalogEntryDTO[]>("/api/v1/mcp-servers/catalog", {
    method: "GET",
  });
}

export function installMcpServerRequest(
  input: InstallMcpServerInput,
): Promise<InstallMcpServerResult> {
  return apiFetch<InstallMcpServerResult>("/api/v1/mcp-servers/install", {
    method: "POST",
    json: input,
  });
}

export function listMcpServersRequest(
  query: Partial<ListMcpServersQuery> = {},
): Promise<McpServerDTO[]> {
  const params = new URLSearchParams();
  if (query.page) params.set("page", String(query.page));
  if (query.pageSize) params.set("pageSize", String(query.pageSize));
  const qs = params.toString();
  return apiFetch<McpServerDTO[]>(
    `/api/v1/mcp-servers${qs ? `?${qs}` : ""}`,
    { method: "GET" },
  );
}

export function getMcpServerRequest(id: string): Promise<McpServerDTO> {
  return apiFetch<McpServerDTO>(`/api/v1/mcp-servers/${id}`, { method: "GET" });
}

export function revealMcpServerRequest(
  id: string,
): Promise<McpServerWithHeadersDTO> {
  return apiFetch<McpServerWithHeadersDTO>(
    `/api/v1/mcp-servers/${id}/reveal`,
    { method: "GET" },
  );
}

export function createMcpServerRequest(
  input: CreateMcpServerInput,
): Promise<McpServerDTO> {
  return apiFetch<McpServerDTO>("/api/v1/mcp-servers", {
    method: "POST",
    json: input,
  });
}

export function updateMcpServerRequest(
  id: string,
  patch: UpdateMcpServerInput,
): Promise<McpServerDTO> {
  return apiFetch<McpServerDTO>(`/api/v1/mcp-servers/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteMcpServerRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/mcp-servers/${id}`, { method: "DELETE" });
}

export function testMcpServerConnectionRequest(
  input: TestMcpServerConnectionInput,
): Promise<TestMcpServerConnectionResult> {
  return apiFetch<TestMcpServerConnectionResult>(
    "/api/v1/mcp-servers/test-connection",
    { method: "POST", json: input },
  );
}

export function startMcpServerOAuthRequest(
  id: string,
  body: { returnTo?: string } = {},
): Promise<{ authorizationUrl: string }> {
  return apiFetch<{ authorizationUrl: string }>(
    `/api/v1/mcp-servers/${id}/oauth/start`,
    { method: "POST", json: body },
  );
}

export function disconnectMcpServerOAuthRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/mcp-servers/${id}/oauth/disconnect`, {
    method: "POST",
  });
}

export function listMcpServerToolsRequest(
  id: string,
  opts: { refresh?: boolean } = {},
): Promise<McpServerToolInfo[]> {
  const qs = opts.refresh ? "?refresh=true" : "";
  return apiFetch<McpServerToolInfo[]>(
    `/api/v1/mcp-servers/${id}/tools${qs}`,
    { method: "GET" },
  );
}

export function listAgentMcpServersRequest(
  agentId: string,
): Promise<AgentMcpServerDTO[]> {
  return apiFetch<AgentMcpServerDTO[]>(
    `/api/v1/agents/${agentId}/mcp-servers`,
    { method: "GET" },
  );
}

export function setAgentMcpServerToolsRequest(
  agentId: string,
  serverId: string,
  input: SetAgentMcpServerToolsInput,
): Promise<AgentMcpServerDTO> {
  return apiFetch<AgentMcpServerDTO>(
    `/api/v1/agents/${agentId}/mcp-servers/${serverId}`,
    { method: "PUT", json: input },
  );
}

export function removeAgentMcpServerRequest(
  agentId: string,
  serverId: string,
): Promise<void> {
  return apiFetch<void>(`/api/v1/agents/${agentId}/mcp-servers/${serverId}`, {
    method: "DELETE",
  });
}
