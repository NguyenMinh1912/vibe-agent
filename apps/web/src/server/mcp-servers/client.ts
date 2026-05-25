import "server-only";

import { ApiError } from "@/lib/api";
import { env } from "@/config/env";

import type { McpServerToolInfo } from "@/lib/validations/mcp-server-schema";

// Single in-memory TTL cache for `tools/list` per server id. Lives for
// the process lifetime — fine because mcp.json never references the
// upstream directly; agents always go through the vibe MCP route which
// runs in the same node process.
const LIST_TOOLS_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 5_000;

type ListEntry = { tools: McpServerToolInfo[]; expiresAt: number };
const listCache = new Map<string, ListEntry>();

export function clearMcpServerCache(serverId?: string): void {
  if (serverId) listCache.delete(serverId);
  else listCache.clear();
}

type JsonRpcRequest = {
  jsonrpc: "2.0";
  id: number;
  method: string;
  params?: Record<string, unknown>;
};

type JsonRpcResponse<T> = {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: { code: number; message: string; data?: unknown };
};

// Reject any URL whose host resolves to a private/loopback/link-local
// range without going through DNS resolution. Two layers: explicit
// host strings (`localhost`, `127.x`, `10.x`, `192.168.x`, `169.254.x`,
// `::1`, fc00::/7) and a default-deny on `file://` / non-http schemes.
function assertOutboundUrlAllowed(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw ApiError.badRequest("MCP server URL is not a valid URL");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw ApiError.badRequest(
      "MCP server URL must use http or https",
    );
  }
  const host = parsed.hostname.toLowerCase();
  const blocked = [
    /^localhost$/,
    /^127(?:\.\d+){3}$/,
    /^0(?:\.\d+){3}$/,
    /^10(?:\.\d+){3}$/,
    /^192\.168(?:\.\d+){2}$/,
    /^172\.(?:1[6-9]|2\d|3[01])(?:\.\d+){2}$/,
    /^169\.254(?:\.\d+){2}$/,
    /^::1$/,
    /^fc[0-9a-f]{2}:/,
    /^fd[0-9a-f]{2}:/,
    /^fe80:/,
  ];
  if (blocked.some((re) => re.test(host))) {
    // Loopback / private / link-local hosts are allowed in development
    // and test by default. In production the operator must opt in via
    // MCP_ALLOW_LOCAL_URLS=true (vibe-agent is self-hosted, so this is
    // the operator's call; multi-tenant deployments should leave it off
    // and rely on a firewall allowlist instead).
    if (process.env.NODE_ENV === "production" && !env.MCP_ALLOW_LOCAL_URLS) {
      throw ApiError.badRequest(
        "MCP server URL host is not allowed (private or loopback range). Set MCP_ALLOW_LOCAL_URLS=true to allow local MCP servers.",
      );
    }
  }
  return parsed;
}

async function jsonRpc<T>(args: {
  url: string;
  headers: Record<string, string>;
  method: string;
  params?: Record<string, unknown>;
  signal?: AbortSignal;
}): Promise<T> {
  const parsed = assertOutboundUrlAllowed(args.url);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (args.signal) {
    args.signal.addEventListener("abort", () => controller.abort(), {
      once: true,
    });
  }

  const body: JsonRpcRequest = {
    jsonrpc: "2.0",
    id: 1,
    method: args.method,
    ...(args.params ? { params: args.params } : {}),
  };

  let res: Response;
  try {
    res = await fetch(parsed.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...args.headers,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      // Outbound only — never forward cookies/credentials.
      credentials: "omit",
    });
  } catch (err) {
    clearTimeout(timer);
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Request to MCP server timed out after ${REQUEST_TIMEOUT_MS}ms`
        : err instanceof Error
          ? err.message
          : "Unknown fetch error";
    throw ApiError.unprocessable(`MCP request failed: ${message}`);
  }
  clearTimeout(timer);

  if (!res.ok) {
    throw ApiError.unprocessable(
      `MCP server returned HTTP ${res.status}: ${res.statusText}`,
    );
  }

  const text = await res.text();
  let parsedBody: JsonRpcResponse<T>;
  try {
    parsedBody = JSON.parse(text) as JsonRpcResponse<T>;
  } catch {
    throw ApiError.unprocessable("MCP server returned non-JSON response");
  }

  if (parsedBody.error) {
    throw ApiError.unprocessable(
      `MCP error (${parsedBody.error.code}): ${parsedBody.error.message}`,
    );
  }
  if (parsedBody.result === undefined) {
    throw ApiError.unprocessable("MCP server returned empty result");
  }
  return parsedBody.result;
}

type ListToolsResult = {
  tools: Array<{
    name: string;
    description?: string;
    inputSchema?: unknown;
  }>;
};

export async function fetchUpstreamTools(args: {
  serverId: string;
  url: string;
  headers: Record<string, string>;
  noCache?: boolean;
}): Promise<McpServerToolInfo[]> {
  if (!args.noCache) {
    const hit = listCache.get(args.serverId);
    if (hit && hit.expiresAt > Date.now()) return hit.tools;
  }

  const result = await jsonRpc<ListToolsResult>({
    url: args.url,
    headers: args.headers,
    method: "tools/list",
  });

  const tools: McpServerToolInfo[] = (result.tools ?? []).map((t) => ({
    name: t.name,
    description: t.description ?? "",
  }));

  listCache.set(args.serverId, {
    tools,
    expiresAt: Date.now() + LIST_TOOLS_TTL_MS,
  });

  return tools;
}

type CallToolResult = {
  content?: Array<{ type: string; text?: string; data?: string; mimeType?: string }>;
  isError?: boolean;
};

export async function callUpstreamTool(args: {
  url: string;
  headers: Record<string, string>;
  toolName: string;
  toolArgs: unknown;
}): Promise<CallToolResult> {
  return jsonRpc<CallToolResult>({
    url: args.url,
    headers: args.headers,
    method: "tools/call",
    params: { name: args.toolName, arguments: args.toolArgs ?? {} },
  });
}

export type TestConnectionResult =
  | { ok: true; toolCount: number; latencyMs: number }
  | { ok: false; error: string };

// Lightweight reachability/handshake probe used by the "Test connection"
// button in the form dialog. Does not touch the listCache so the user can
// always see fresh state. Returns a structured result rather than throwing
// because the UI wants to render success/failure inline either way.
export async function probeMcpServer(args: {
  url: string;
  headers: Record<string, string>;
}): Promise<TestConnectionResult> {
  const start = Date.now();
  try {
    const result = await jsonRpc<ListToolsResult>({
      url: args.url,
      headers: args.headers,
      method: "tools/list",
    });
    return {
      ok: true,
      toolCount: result.tools?.length ?? 0,
      latencyMs: Date.now() - start,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unknown error";
    return { ok: false, error: message };
  }
}
