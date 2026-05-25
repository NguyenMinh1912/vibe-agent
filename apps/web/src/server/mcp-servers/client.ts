import "server-only";

import { ApiError } from "@/lib/api";
import { env } from "@/config/env";
import { createLogger } from "@/server/log";

import type { McpServerToolInfo } from "@/lib/validations/mcp-server-schema";

const log = createLogger("mcp-servers/client");

// Cap on how much of an upstream response body we keep for diagnostics.
// Large enough to capture a JSON-RPC error envelope or an HTML 4xx page
// snippet without bloating logs / error strings.
const ERROR_BODY_LIMIT = 512;

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}… (+${text.length - max} more)`;
}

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
// Exported so OAuth discovery / token endpoints can reuse the same
// SSRF guard before fetching upstream URLs the user (or upstream's
// metadata document) supplied.
export function assertOutboundUrlAllowed(rawUrl: string): URL {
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

// Streamable HTTP MCP servers (e.g. mcp.context7.com/mcp) respond with
// `text/event-stream` and may reject requests that only accept JSON
// with a 400. Parses a one-shot SSE response and returns the JSON
// payload of the first `data:` event (which is the JSON-RPC response).
function parseSseResponse(text: string): string | null {
  for (const rawEvent of text.split(/\r?\n\r?\n/)) {
    const dataLines: string[] = [];
    for (const line of rawEvent.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).replace(/^ /, ""));
      }
    }
    if (dataLines.length > 0) return dataLines.join("\n");
  }
  return null;
}

// Streamable HTTP MCP servers (e.g. Context7) require a session handshake
// before any other call:
//   1. POST `initialize`, capture the `Mcp-Session-Id` response header
//   2. POST `notifications/initialized` with that session header (no id)
//   3. POST the actual method with the session header
// Without this they reject `tools/list` with -32000 "No valid session ID
// provided". We pin to a recent protocol version and identify as
// vibe-agent so server-side logs are useful.
const MCP_PROTOCOL_VERSION = "2025-03-26";
const MCP_CLIENT_INFO = { name: "vibe-agent", version: "0.1.0" };
const MCP_SESSION_HEADER = "mcp-session-id";

async function postToMcp(args: {
  url: URL;
  headers: Record<string, string>;
  body: JsonRpcRequest | JsonRpcNotification;
  logCtx: Record<string, unknown>;
}): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(args.url.toString(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        // Streamable HTTP MCP servers require BOTH json and SSE in
        // Accept and will return 400/406 if either is missing.
        accept: "application/json, text/event-stream",
        ...args.headers,
      },
      body: JSON.stringify(args.body),
      signal: controller.signal,
      // Outbound only — never forward cookies/credentials.
      credentials: "omit",
    });
  } catch (err) {
    const message =
      err instanceof Error && err.name === "AbortError"
        ? `Request to MCP server timed out after ${REQUEST_TIMEOUT_MS}ms`
        : err instanceof Error
          ? err.message
          : "Unknown fetch error";
    log.warn("upstream fetch error", { ...args.logCtx, error: message });
    throw ApiError.unprocessable(`MCP request failed: ${message}`);
  } finally {
    clearTimeout(timer);
  }
}

type JsonRpcNotification = {
  jsonrpc: "2.0";
  method: string;
  params?: Record<string, unknown>;
};

function buildLogCtx(
  url: URL,
  method: string,
  headers: Record<string, string>,
): Record<string, unknown> {
  const headerKeys = Object.keys(headers);
  return {
    url: url.toString(),
    method,
    headerKeys: headerKeys.length > 0 ? headerKeys.join(",") : undefined,
  };
}

type JsonRpcOk<T> = { result: T; responseHeaders: Headers };

async function jsonRpc<T>(args: {
  url: string;
  headers: Record<string, string>;
  method: string;
  params?: Record<string, unknown>;
}): Promise<JsonRpcOk<T>> {
  const parsed = assertOutboundUrlAllowed(args.url);

  // Header keys only — values may contain secrets (Bearer tokens, API
  // keys). Useful for spotting misnamed auth headers (e.g. the user
  // passed `CONTEXT7_API_KEY` when the server expects `Authorization`).
  const logCtx = buildLogCtx(parsed, args.method, args.headers);
  log.debug("upstream request", logCtx);

  const body: JsonRpcRequest = {
    jsonrpc: "2.0",
    id: 1,
    method: args.method,
    ...(args.params ? { params: args.params } : {}),
  };
  const res = await postToMcp({ url: parsed, headers: args.headers, body, logCtx });

  if (!res.ok) {
    // Capture the response body so the operator can see what the
    // upstream actually complained about (e.g. "missing Authorization
    // header", "unknown API key"). Without this the UI just shows
    // "HTTP 400" with no clue.
    let bodyExcerpt = "";
    try {
      const raw = await res.text();
      bodyExcerpt = truncate(raw.trim(), ERROR_BODY_LIMIT);
    } catch {
      bodyExcerpt = "<unreadable body>";
    }
    log.warn("upstream returned non-2xx", {
      ...logCtx,
      status: res.status,
      statusText: res.statusText,
      contentType: res.headers.get("content-type") ?? undefined,
      body: bodyExcerpt || undefined,
    });
    const suffix = bodyExcerpt ? `: ${bodyExcerpt}` : "";
    throw ApiError.unprocessable(
      `MCP server returned HTTP ${res.status} ${res.statusText}${suffix}`,
    );
  }

  const text = await res.text();
  const contentType = res.headers.get("content-type") ?? "";
  const isSse = contentType.toLowerCase().includes("text/event-stream");

  const jsonText = isSse ? parseSseResponse(text) : text;
  if (jsonText === null) {
    log.warn("upstream SSE response had no data event", {
      ...logCtx,
      body: truncate(text.trim(), ERROR_BODY_LIMIT),
    });
    throw ApiError.unprocessable(
      "MCP server returned an SSE response with no data event",
    );
  }

  let parsedBody: JsonRpcResponse<T>;
  try {
    parsedBody = JSON.parse(jsonText) as JsonRpcResponse<T>;
  } catch {
    log.warn("upstream returned non-JSON response", {
      ...logCtx,
      contentType: contentType || undefined,
      body: truncate(jsonText.trim(), ERROR_BODY_LIMIT),
    });
    throw ApiError.unprocessable(
      `MCP server returned non-JSON response: ${truncate(jsonText.trim(), ERROR_BODY_LIMIT)}`,
    );
  }

  if (parsedBody.error) {
    log.warn("upstream returned JSON-RPC error", {
      ...logCtx,
      code: parsedBody.error.code,
      message: parsedBody.error.message,
    });
    throw ApiError.unprocessable(
      `MCP error (${parsedBody.error.code}): ${parsedBody.error.message}`,
    );
  }
  if (parsedBody.result === undefined) {
    log.warn("upstream returned empty result", logCtx);
    throw ApiError.unprocessable("MCP server returned empty result");
  }
  return { result: parsedBody.result, responseHeaders: res.headers };
}

// `notifications/initialized` and similar notifications have no `id` and
// the server responds with 202 Accepted and empty body. We don't parse
// the body, only check that the HTTP status is 2xx.
async function sendMcpNotification(args: {
  url: string;
  headers: Record<string, string>;
  method: string;
  params?: Record<string, unknown>;
}): Promise<void> {
  const parsed = assertOutboundUrlAllowed(args.url);
  const logCtx = buildLogCtx(parsed, args.method, args.headers);
  log.debug("upstream notification", logCtx);

  const body: JsonRpcNotification = {
    jsonrpc: "2.0",
    method: args.method,
    ...(args.params ? { params: args.params } : {}),
  };
  const res = await postToMcp({ url: parsed, headers: args.headers, body, logCtx });
  if (!res.ok) {
    let bodyExcerpt = "";
    try {
      bodyExcerpt = truncate((await res.text()).trim(), ERROR_BODY_LIMIT);
    } catch {
      // ignore
    }
    log.warn("notification returned non-2xx", {
      ...logCtx,
      status: res.status,
      statusText: res.statusText,
      body: bodyExcerpt || undefined,
    });
    const suffix = bodyExcerpt ? `: ${bodyExcerpt}` : "";
    throw ApiError.unprocessable(
      `MCP notification "${args.method}" failed: HTTP ${res.status} ${res.statusText}${suffix}`,
    );
  }
  // Drain the body so the connection can be reused.
  try {
    await res.text();
  } catch {
    // ignore
  }
}

type InitializeResult = {
  protocolVersion?: string;
  capabilities?: Record<string, unknown>;
  serverInfo?: { name?: string; version?: string };
};

// Run the MCP session handshake and return headers to attach to every
// subsequent call. Servers that don't use session IDs (legacy / simple
// JSON-RPC) just return no `Mcp-Session-Id`; we still send `initialize`
// because the spec requires it and Streamable HTTP servers like
// Context7 reject everything else until they see it.
async function openMcpSession(args: {
  url: string;
  headers: Record<string, string>;
}): Promise<Record<string, string>> {
  const init = await jsonRpc<InitializeResult>({
    url: args.url,
    headers: args.headers,
    method: "initialize",
    params: {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: MCP_CLIENT_INFO,
    },
  });
  const sessionId = init.responseHeaders.get(MCP_SESSION_HEADER);
  const sessionHeaders: Record<string, string> = sessionId
    ? { "Mcp-Session-Id": sessionId }
    : {};

  // The MCP spec requires the client to send this after initialize.
  // Some servers tolerate skipping it; many do not.
  try {
    await sendMcpNotification({
      url: args.url,
      headers: { ...args.headers, ...sessionHeaders },
      method: "notifications/initialized",
    });
  } catch (err) {
    log.warn("notifications/initialized failed (continuing)", {
      url: args.url,
      error: err instanceof Error ? err.message : String(err),
    });
  }

  return sessionHeaders;
}

// High-level: open a session, call the method with session headers,
// return the result. Used by every public helper below.
async function mcpCall<T>(args: {
  url: string;
  headers: Record<string, string>;
  method: string;
  params?: Record<string, unknown>;
}): Promise<T> {
  const sessionHeaders = await openMcpSession({
    url: args.url,
    headers: args.headers,
  });
  const { result } = await jsonRpc<T>({
    url: args.url,
    headers: { ...args.headers, ...sessionHeaders },
    method: args.method,
    params: args.params,
  });
  return result;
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

  const result = await mcpCall<ListToolsResult>({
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
  return mcpCall<CallToolResult>({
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
  const headerKeys = Object.keys(args.headers);
  log.info("test connection start", {
    url: args.url,
    headerKeys: headerKeys.length > 0 ? headerKeys.join(",") : undefined,
  });
  try {
    const result = await mcpCall<ListToolsResult>({
      url: args.url,
      headers: args.headers,
      method: "tools/list",
    });
    const latencyMs = Date.now() - start;
    log.info("test connection ok", {
      url: args.url,
      toolCount: result.tools?.length ?? 0,
      latencyMs,
    });
    return {
      ok: true,
      toolCount: result.tools?.length ?? 0,
      latencyMs,
    };
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Unknown error";
    log.warn("test connection failed", {
      url: args.url,
      latencyMs: Date.now() - start,
      error: message,
    });
    return { ok: false, error: message };
  }
}
