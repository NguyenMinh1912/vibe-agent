import "server-only";

import { ApiError, ErrorCode } from "@/lib/api";
import type { McpServer } from "@/lib/db/schema/mcp-servers";
import {
  buildHeadersFromTemplate,
  findMcpServerTemplate,
  findTemplateAuthOption,
  listMcpServerTemplates,
  type McpCatalogEntryDTO,
} from "@/lib/mcp-server-catalog";
import type {
  AgentMcpServerDTO,
  CreateMcpServerInput,
  InstallMcpServerInput,
  ListMcpServersQuery,
  McpAuthKind,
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
  getValidAccessToken,
  OAuthNotConnectedError,
  OAuthTokenExpiredError,
} from "./oauth";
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
  findMcpServersByOwnerTemplates,
  insertMcpServer,
  listAgentMcpServerLinks,
  listEnabledMcpServers,
  listMcpServersPage,
  updateMcpServer,
  upsertAgentMcpServerLink,
} from "./server.repository";
import { startMcpOAuthFlow, type McpOAuthStatePayload } from "./oauth";

function toAuthKind(row: McpServer): McpAuthKind {
  return row.authKind === "oauth" ? "oauth" : "headers";
}

function toDTO(row: McpServer): McpServerDTO {
  const authKind = toAuthKind(row);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description ?? null,
    url: row.url,
    enabled: row.enabled,
    hasHeaders: isEncryptedHeaders(row.headersEncrypted),
    authKind,
    oauth:
      authKind === "oauth"
        ? {
            connectedAt: row.oauthConnectedAt
              ? row.oauthConnectedAt.toISOString()
              : null,
            subject: row.oauthConnectedSubject ?? null,
            hasTokens: isEncryptedHeaders(row.oauthTokensEncrypted),
          }
        : null,
    templateId: row.templateId ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function readHeaders(row: McpServer): Record<string, string> {
  if (!isEncryptedHeaders(row.headersEncrypted)) return {};
  return decryptHeaders(row.headersEncrypted);
}

// Build the outbound header set for a saved server. For 'headers' rows
// (default) this is just the decrypted blob. For 'oauth' rows we look up
// a live access token (refreshing if needed) and inject Authorization.
// Throws OAuthNotConnectedError / OAuthTokenExpiredError so the route
// layer can translate them to a typed UI error.
async function buildOutboundHeaders(
  row: McpServer,
): Promise<Record<string, string>> {
  if (row.authKind === "oauth") {
    const accessToken = await getValidAccessToken(row.id);
    return { Authorization: `Bearer ${accessToken}` };
  }
  return readHeaders(row);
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
    authKind: input.authKind ?? "headers",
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
  if (patch.authKind !== undefined) next.authKind = patch.authKind;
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
  const headers = await buildOutboundHeaders(row);
  return fetchUpstreamTools({
    serverId: row.id,
    url: row.url,
    headers,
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
    try {
      headers = await buildOutboundHeaders(row);
    } catch (err) {
      if (
        err instanceof OAuthNotConnectedError ||
        err instanceof OAuthTokenExpiredError
      ) {
        return { ok: false, error: err.message };
      }
      throw err;
    }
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
  // OAuth rows resolve their Authorization header per-server, possibly
  // triggering a token refresh. Run them in parallel so loading the
  // agent's full MCP set doesn't serialize on refresh round-trips.
  const out = await Promise.all(
    rows.map(async (server) => {
      try {
        const headers = await buildOutboundHeaders(server);
        return { server, headers };
      } catch (err) {
        if (
          err instanceof OAuthNotConnectedError ||
          err instanceof OAuthTokenExpiredError
        ) {
          // Drop disconnected OAuth servers from the multiplexer — they
          // can't serve any tools right now and shouldn't fail-stop the
          // entire fan-out.
          return null;
        }
        throw err;
      }
    }),
  );
  return out.filter((entry): entry is ServerWithHeaders => entry !== null);
}

export async function loadEnabledServerWithHeadersBySlug(
  slug: string,
): Promise<ServerWithHeaders | null> {
  const row = await findMcpServerBySlug(slug);
  if (!row || !row.enabled) return null;
  try {
    const headers = await buildOutboundHeaders(row);
    return { server: row, headers };
  } catch (err) {
    if (
      err instanceof OAuthNotConnectedError ||
      err instanceof OAuthTokenExpiredError
    ) {
      return null;
    }
    throw err;
  }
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

// ---------- catalog ----------

// Returns the curated template list annotated with whether the
// caller has already installed each one. Marker is scoped to the
// caller's own rows.
export async function listMcpServerCatalog(
  ownerUserId: string,
): Promise<McpCatalogEntryDTO[]> {
  const templates = listMcpServerTemplates();
  const installs = await findMcpServersByOwnerTemplates(
    ownerUserId,
    templates.map((t) => t.id),
  );
  const byTemplate = new Map(
    installs
      .filter((row) => row.templateId)
      .map((row) => [row.templateId as string, row]),
  );
  return templates.map((tpl) => {
    const row = byTemplate.get(tpl.id);
    if (!row) return { ...tpl, installed: null };
    const authKind = toAuthKind(row);
    const connected =
      authKind === "oauth"
        ? isEncryptedHeaders(row.oauthTokensEncrypted)
        : isEncryptedHeaders(row.headersEncrypted);
    return {
      ...tpl,
      installed: {
        serverId: row.id,
        enabled: row.enabled,
        authKind,
        connected,
      },
    };
  });
}

// Append "-2", "-3", ... until the slug is free. Bounded so a
// pathological collision case can't loop.
async function uniqueSlug(base: string): Promise<string> {
  if (!(await findMcpServerBySlug(base))) return base;
  for (let i = 2; i <= 50; i++) {
    const candidate = `${base}-${i}`;
    if (!(await findMcpServerBySlug(candidate))) return candidate;
  }
  throw ApiError.unprocessable(
    `Could not derive a free slug from "${base}" after 50 attempts`,
  );
}

export type InstallMcpServerOutput = {
  server: McpServerDTO;
  // Present when authKind === "oauth". The route handler is
  // responsible for translating the embedded `statePayload` into the
  // OAuth state cookie on its own response.
  oauth?: {
    authorizationUrl: string;
    statePayload: McpOAuthStatePayload;
  };
};

// Create a new mcp_servers row from a catalog template. Returns the
// freshly created DTO plus, for oauth installs, the data the route
// needs to set the state cookie and forward the popup URL.
export async function installMcpServerFromCatalog(args: {
  input: InstallMcpServerInput;
  ownerUserId: string;
}): Promise<InstallMcpServerOutput> {
  const { input, ownerUserId } = args;
  const template = findMcpServerTemplate(input.templateId);
  if (!template) {
    throw ApiError.notFound(`Unknown catalog template "${input.templateId}"`);
  }
  const authOption = findTemplateAuthOption(template, input.authKind);
  if (!authOption) {
    throw ApiError.unprocessable(
      `Template "${template.id}" does not support authKind="${input.authKind}"`,
    );
  }

  // Reject a second install of the same template for this user. The
  // partial unique index also enforces this at the DB level, but we
  // surface a friendlier 409 with the existing row id so the UI can
  // route the user to settings.
  const [existing] = await findMcpServersByOwnerTemplates(ownerUserId, [
    template.id,
  ]);
  if (existing) {
    throw new ApiError(
      ErrorCode.CONFLICT,
      `${template.name} is already installed`,
      { serverId: existing.id, templateId: template.id },
    );
  }

  let headersEncrypted: McpServer["headersEncrypted"] = null;
  if (authOption.kind === "headers") {
    const built = buildHeadersFromTemplate({
      fields: authOption.fields,
      values: input.apiKey ?? {},
    });
    if (!built.ok) {
      throw ApiError.unprocessable(
        `Invalid API key fields: ${built.error.code} (${built.error.fieldId})`,
      );
    }
    headersEncrypted = encryptHeaders(built.headers);
  }

  const slug = await uniqueSlug(input.slug ?? template.slug);
  const row = await insertMcpServer({
    ownerUserId,
    name: input.name ?? template.name,
    slug,
    description: template.description,
    url: template.url,
    enabled: true,
    authKind: authOption.kind,
    headersEncrypted,
    templateId: template.id,
  });

  if (authOption.kind === "headers") {
    return { server: toDTO(row) };
  }

  // OAuth path — kick off the discovery + DCR + PKCE chain so the
  // client can open the popup in the same round-trip.
  const { authorizationUrl, statePayload } = await startMcpOAuthFlow({
    serverId: row.id,
    userId: ownerUserId,
    returnTo: input.returnTo ?? "/mcp-servers",
  });
  // Re-fetch the row so the returned DTO reflects any writes made by
  // startMcpOAuthFlow (oauthMetadata, oauthClientEncrypted).
  const refreshed = (await findMcpServerById(row.id)) ?? row;
  return {
    server: toDTO(refreshed),
    oauth: { authorizationUrl, statePayload },
  };
}
