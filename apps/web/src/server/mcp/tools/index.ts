import "server-only";

import type { Actor } from "@/lib/api";
import { isApiError } from "@/lib/api";
import {
  callUpstreamTool,
  fetchUpstreamTools,
  loadAgentServerAllowlists,
  loadEnabledServerWithHeadersBySlug,
  loadEnabledServersWithHeaders,
} from "@/server/mcp-servers";

import { RpcError, RpcErrorCode } from "../protocol";
import { agentsTools } from "./agents.tools";
import { ciCdTools } from "./ci-cd.tools";
import { commentsTools } from "./comments.tools";
import { documentsTools } from "./documents.tools";
import { textResult } from "./helpers";
import { issueAgentsTools } from "./issue-agents.tools";
import { issuesTools } from "./issues.tools";
import { myIssueContextTools } from "./my-issue-context.tools";
import { projectsTools } from "./projects.tools";
import { sessionTools } from "./session.tools";
import type { PublicTool, ToolDefinition, ToolResult } from "./types";

export type { PublicTool, ToolContent, ToolDefinition, ToolResult } from "./types";

// Separator between a 3rd-party server slug and the upstream tool name
// in the multiplexed namespace. No internal tool may contain `__`
// (enforced by the test in tools/index.test.ts).
const SLUG_SEPARATOR = "__";

// Order matches the legacy registration order — the catalog drives the
// agent allowlist UI, so we keep it stable across the refactor.
export const TOOLS: ReadonlyArray<ToolDefinition> = [
  ...projectsTools,
  ...issuesTools,
  ...commentsTools,
  ...documentsTools,
  ...myIssueContextTools,
  ...issueAgentsTools,
  ...agentsTools,
  ...sessionTools,
  ...ciCdTools,
];

const TOOLS_BY_NAME = new Map(TOOLS.map((t) => [t.name, t]));

function parsePrefixedToolName(
  name: string,
): { slug: string; upstreamName: string } | null {
  const idx = name.indexOf(SLUG_SEPARATOR);
  if (idx <= 0) return null;
  const slug = name.slice(0, idx);
  const upstreamName = name.slice(idx + SLUG_SEPARATOR.length);
  if (!slug || !upstreamName) return null;
  return { slug, upstreamName };
}

// Returns the internal vibe tool catalog only, optionally filtered to
// an agent's allowlist. Used by the existing per-agent allowlist UI
// and the `/api/v1/mcp/tools` endpoint. 3rd-party tools have their own
// per-server allowlist surface; see `listMergedTools` for the
// catalog the MCP route actually exposes to claude.
export function listTools(actor?: Actor): PublicTool[] {
  const allowed = actor?.agent?.allowedTools;
  const source = allowed
    ? TOOLS.filter((t) => allowed.includes(t.name))
    : TOOLS;
  return source.map(({ name, description, inputSchema }) => ({
    name,
    description,
    inputSchema,
  }));
}

// Catalog exposed to clients of the vibe MCP route. Returns internal
// vibe tools followed by 3rd-party tools prefixed with their server
// slug (`<slug>__<toolName>`). 3rd-party fetches happen in parallel;
// per-upstream failures are logged and skipped instead of failing the
// whole list call.
export async function listMergedTools(actor?: Actor): Promise<PublicTool[]> {
  const internal = listTools(actor);
  const external = await listExternalTools(actor);
  return [...internal, ...external];
}

async function listExternalTools(actor?: Actor): Promise<PublicTool[]> {
  const servers = await loadEnabledServersWithHeaders();
  if (servers.length === 0) return [];

  const agentAllowlists = actor?.agent?.id
    ? await loadAgentServerAllowlists(actor.agent.id)
    : null;

  const fetches = servers.map(async (entry) => {
    if (agentAllowlists && !agentAllowlists.has(entry.server.id)) return [];
    try {
      const upstream = await fetchUpstreamTools({
        serverId: entry.server.id,
        url: entry.server.url,
        headers: entry.headers,
      });
      const allowed = agentAllowlists?.get(entry.server.id);
      return upstream
        .filter((t) => !allowed || allowed.includes(t.name))
        .map(
          (t): PublicTool => ({
            name: `${entry.server.slug}${SLUG_SEPARATOR}${t.name}`,
            description: t.description ?? "",
            inputSchema: { type: "object", additionalProperties: true },
          }),
        );
    } catch (err) {
      console.warn(
        `[mcp] failed to list tools for server ${entry.server.slug}:`,
        err instanceof Error ? err.message : err,
      );
      return [];
    }
  });

  const settled = await Promise.all(fetches);
  return settled.flat();
}

// Run a tool by name. Domain errors (NOT_FOUND, validation failures from the
// service layer) are surfaced via `isError: true` so the model can recover
// without the JSON-RPC call itself "failing".
export async function callTool(
  actor: Actor,
  name: string,
  args: unknown,
): Promise<ToolResult> {
  const prefixed = parsePrefixedToolName(name);
  if (prefixed) return callExternalTool(actor, prefixed, args);
  return callInternalTool(actor, name, args);
}

async function callInternalTool(
  actor: Actor,
  name: string,
  args: unknown,
): Promise<ToolResult> {
  const tool = TOOLS_BY_NAME.get(name);
  if (!tool) {
    throw new RpcError(
      RpcErrorCode.METHOD_NOT_FOUND,
      `Unknown tool: ${name}`,
    );
  }
  const allowed = actor.agent?.allowedTools;
  if (allowed && !allowed.includes(name)) {
    throw new RpcError(
      RpcErrorCode.METHOD_NOT_FOUND,
      `Tool not available for this agent: ${name}`,
    );
  }
  try {
    return await tool.handler(actor, args);
  } catch (err) {
    if (err instanceof RpcError) throw err;
    if (isApiError(err)) {
      return textResult(`${err.code}: ${err.message}`, { isError: true });
    }
    const message = err instanceof Error ? err.message : "Unknown tool error";
    return textResult(message, { isError: true });
  }
}

async function callExternalTool(
  actor: Actor,
  prefixed: { slug: string; upstreamName: string },
  args: unknown,
): Promise<ToolResult> {
  const found = await loadEnabledServerWithHeadersBySlug(prefixed.slug);
  if (!found) {
    throw new RpcError(
      RpcErrorCode.METHOD_NOT_FOUND,
      `Unknown tool: ${prefixed.slug}${SLUG_SEPARATOR}${prefixed.upstreamName}`,
    );
  }

  // Agent-bound: require an explicit link to this server AND the tool
  // in its allowlist. User-bound keys see everything.
  if (actor.agent?.id) {
    const allowlists = await loadAgentServerAllowlists(actor.agent.id);
    const allowed = allowlists.get(found.server.id);
    if (!allowed || !allowed.includes(prefixed.upstreamName)) {
      throw new RpcError(
        RpcErrorCode.METHOD_NOT_FOUND,
        `Tool not available for this agent: ${prefixed.slug}${SLUG_SEPARATOR}${prefixed.upstreamName}`,
      );
    }
  }

  try {
    const result = await callUpstreamTool({
      url: found.server.url,
      headers: found.headers,
      toolName: prefixed.upstreamName,
      toolArgs: args,
    });
    return adaptUpstreamCallResult(result);
  } catch (err) {
    if (isApiError(err)) {
      return textResult(`${err.code}: ${err.message}`, { isError: true });
    }
    const message = err instanceof Error ? err.message : "Unknown tool error";
    return textResult(message, { isError: true });
  }
}

type UpstreamContent = {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
};

function adaptUpstreamCallResult(result: {
  content?: UpstreamContent[];
  isError?: boolean;
}): ToolResult {
  const blocks = (result.content ?? []).map((c) => {
    if (c.type === "text" && typeof c.text === "string") {
      return { type: "text" as const, text: c.text };
    }
    return {
      type: "text" as const,
      text:
        c.type === "image"
          ? `[image content omitted, mimeType=${c.mimeType ?? "unknown"}]`
          : `[unsupported content type: ${c.type}]`,
    };
  });
  return {
    content: blocks.length > 0 ? blocks : [{ type: "text", text: "" }],
    ...(result.isError ? { isError: true } : {}),
  };
}
