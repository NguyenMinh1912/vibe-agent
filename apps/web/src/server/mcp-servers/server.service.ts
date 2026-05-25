import "server-only";

import { ApiError } from "@/lib/api";
import type { McpServer } from "@/lib/db/schema/mcp-servers";
import type {
  AgentMcpServerDTO,
  CreateMcpServerInput,
  ListMcpServersQuery,
  McpServerDTO,
  McpServerToolInfo,
  McpServerWithHeadersDTO,
  SetAgentMcpServerToolsInput,
  TestMcpServerConnectionInput,
  TestMcpServerConnectionResult,
  UpdateMcpServerInput,
} from "@/lib/validations/mcp-server-schema";
import { findAgentById } from "@/server/agents/agent.repository";

import {
  callUpstreamTool,
  clearMcpServerCache,
  fetchUpstreamTools,
  probeMcpServer,
} from "./client";
import {
  decryptHeaders,
  encryptHeaders,
  isEncryptedHeaders,
} from "./secret";
import {
  deleteAgentMcpServerLink,
  deleteMcpServer,
  findAgentMcpServerLink,
  findMcpServerById,
  findMcpServerBySlug,
  insertMcpServer,
  listAgentMcpServerLinks,
  listEnabledMcpServers,
  listMcpServersPage,
  updateMcpServer,
  upsertAgentMcpServerLink,
} from "./server.repository";

function toDTO(row: McpServer): McpServerDTO {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? null,
    url: row.url,
    enabled: row.enabled,
    hasHeaders: isEncryptedHeaders(row.headersEncrypted),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function readHeaders(row: McpServer): Record<string, string> {
  if (!isEncryptedHeaders(row.headersEncrypted)) return {};
  return decryptHeaders(row.headersEncrypted);
}

export async function listMcpServers(
  q: ListMcpServersQuery,
): Promise<{
  items: McpServerDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const { items, total } = await listMcpServersPage(q);
  return {
    items: items.map(toDTO),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

export async function getMcpServerById(id: string): Promise<McpServerDTO> {
  const row = await findMcpServerById(id);
  if (!row) throw ApiError.notFound("MCP server not found");
  return toDTO(row);
}

export async function revealMcpServerById(
  id: string,
): Promise<McpServerWithHeadersDTO> {
  const row = await findMcpServerById(id);
  if (!row) throw ApiError.notFound("MCP server not found");
  return { ...toDTO(row), headers: readHeaders(row) };
}

export async function createMcpServer(
  input: CreateMcpServerInput,
  ownerUserId: string,
): Promise<McpServerDTO> {
  const slugClash = await findMcpServerBySlug(input.slug);
  if (slugClash) {
    throw ApiError.unprocessable(
      `A server with slug "${input.slug}" already exists`,
    );
  }

  const row = await insertMcpServer({
    ownerUserId,
    name: input.name,
    slug: input.slug,
    description: input.description ?? null,
    url: input.url,
    enabled: input.enabled ?? true,
    headersEncrypted: input.headers
      ? encryptHeaders(input.headers)
      : null,
  });
  return toDTO(row);
}

export async function updateMcpServerById(
  id: string,
  patch: UpdateMcpServerInput,
): Promise<McpServerDTO> {
  const existing = await findMcpServerById(id);
  if (!existing) throw ApiError.notFound("MCP server not found");

  const next: Partial<McpServer> = {};
  if (patch.name !== undefined) next.name = patch.name;
  if (patch.description !== undefined) next.description = patch.description;
  if (patch.url !== undefined) next.url = patch.url;
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.headers !== undefined) {
    next.headersEncrypted = patch.headers
      ? encryptHeaders(patch.headers)
      : null;
  }

  const row = await updateMcpServer(id, next);
  if (!row) throw ApiError.notFound("MCP server not found");
  clearMcpServerCache(id);
  return toDTO(row);
}

export async function deleteMcpServerById(id: string): Promise<void> {
  const ok = await deleteMcpServer(id);
  if (!ok) throw ApiError.notFound("MCP server not found");
  clearMcpServerCache(id);
}

// Live tool discovery for the configuration UI / agent allowlist editor.
// Cached in-memory for 60s; pass `noCache: true` to force a refetch
// (used by the "refresh" button in the agent allowlist editor).
export async function listMcpServerTools(
  id: string,
  opts: { noCache?: boolean } = {},
): Promise<McpServerToolInfo[]> {
  const row = await findMcpServerById(id);
  if (!row) throw ApiError.notFound("MCP server not found");
  if (!row.enabled) return [];
  return fetchUpstreamTools({
    serverId: row.id,
    url: row.url,
    headers: readHeaders(row),
    noCache: opts.noCache,
  });
}

// Probe an MCP endpoint with the given URL+headers (or with the saved
// headers of an existing server when only `id` is supplied). Used by the
// "Test connection" button in the configuration UI — always returns a
// structured result so the caller can render either outcome.
export async function testMcpServerConnection(
  input: TestMcpServerConnectionInput,
): Promise<TestMcpServerConnectionResult> {
  let headers = input.headers ?? {};
  if (input.id && !input.headers) {
    const row = await findMcpServerById(input.id);
    if (!row) throw ApiError.notFound("MCP server not found");
    headers = readHeaders(row);
  }
  return probeMcpServer({ url: input.url, headers });
}

// ---------- multiplexer-facing helpers ----------

export type ServerWithHeaders = {
  server: McpServer;
  headers: Record<string, string>;
};

export async function loadEnabledServersWithHeaders(): Promise<
  ServerWithHeaders[]
> {
  const rows = await listEnabledMcpServers();
  return rows.map((server) => ({ server, headers: readHeaders(server) }));
}

export async function loadEnabledServerWithHeadersBySlug(
  slug: string,
): Promise<ServerWithHeaders | null> {
  const row = await findMcpServerBySlug(slug);
  if (!row || !row.enabled) return null;
  return { server: row, headers: readHeaders(row) };
}

export async function dispatchUpstreamToolCall(args: {
  slug: string;
  toolName: string;
  toolArgs: unknown;
}) {
  const found = await loadEnabledServerWithHeadersBySlug(args.slug);
  if (!found) {
    throw ApiError.notFound(`MCP server not enabled: ${args.slug}`);
  }
  return callUpstreamTool({
    url: found.server.url,
    headers: found.headers,
    toolName: args.toolName,
    toolArgs: args.toolArgs,
  });
}

// ---------- agent ↔ server links ----------

export async function listAgentMcpServers(
  agentId: string,
): Promise<AgentMcpServerDTO[]> {
  const agent = await findAgentById(agentId);
  if (!agent) throw ApiError.notFound("Agent not found");

  const [links, servers] = await Promise.all([
    listAgentMcpServerLinks(agentId),
    listEnabledMcpServers(),
  ]);
  const byId = new Map(servers.map((s) => [s.id, s]));
  const dtos: AgentMcpServerDTO[] = [];
  for (const link of links) {
    const server = byId.get(link.serverId);
    if (!server) continue;
    dtos.push({
      serverId: server.id,
      slug: server.slug,
      name: server.name,
      enabled: server.enabled,
      allowedTools: link.allowedTools,
    });
  }
  return dtos;
}

// Used by the multiplexer to filter upstream tools for an agent. Skips
// servers the agent has no row for so we don't leak tools by default.
export async function loadAgentServerAllowlists(
  agentId: string,
): Promise<Map<string, string[]>> {
  const links = await listAgentMcpServerLinks(agentId);
  const map = new Map<string, string[]>();
  for (const link of links) map.set(link.serverId, link.allowedTools);
  return map;
}

export async function setAgentMcpServerTools(
  agentId: string,
  serverId: string,
  input: SetAgentMcpServerToolsInput,
): Promise<AgentMcpServerDTO> {
  const [agent, server] = await Promise.all([
    findAgentById(agentId),
    findMcpServerById(serverId),
  ]);
  if (!agent) throw ApiError.notFound("Agent not found");
  if (!server) throw ApiError.notFound("MCP server not found");

  await upsertAgentMcpServerLink({
    agentId,
    serverId,
    allowedTools: input.allowedTools,
  });

  const link = await findAgentMcpServerLink(agentId, serverId);
  return {
    serverId: server.id,
    slug: server.slug,
    name: server.name,
    enabled: server.enabled,
    allowedTools: link?.allowedTools ?? [],
  };
}

export async function removeAgentMcpServer(
  agentId: string,
  serverId: string,
): Promise<void> {
  const ok = await deleteAgentMcpServerLink(agentId, serverId);
  if (!ok) {
    throw ApiError.notFound("Agent is not linked to this MCP server");
  }
}
