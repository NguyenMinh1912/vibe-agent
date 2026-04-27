import "server-only";

// JSON-RPC 2.0 envelopes used by MCP. The MCP spec layers its own message
// shapes on top, but the wire framing is plain JSON-RPC.

export const JSONRPC_VERSION = "2.0";

// Defaults to the MCP version we implement against. We echo the client's
// requested version when it falls within the set we know how to speak.
export const SUPPORTED_PROTOCOL_VERSIONS = [
  "2025-06-18",
  "2025-03-26",
  "2024-11-05",
] as const;
export const DEFAULT_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export const SERVER_INFO = {
  name: "vibe-agent",
  version: "0.1.0",
} as const;

export type JsonRpcId = string | number | null;

export type JsonRpcRequest = {
  jsonrpc: typeof JSONRPC_VERSION;
  id: JsonRpcId;
  method: string;
  params?: unknown;
};

export type JsonRpcNotification = {
  jsonrpc: typeof JSONRPC_VERSION;
  method: string;
  params?: unknown;
};

export type JsonRpcSuccess<T = unknown> = {
  jsonrpc: typeof JSONRPC_VERSION;
  id: JsonRpcId;
  result: T;
};

export type JsonRpcError = {
  jsonrpc: typeof JSONRPC_VERSION;
  id: JsonRpcId;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
};

export type JsonRpcResponse = JsonRpcSuccess | JsonRpcError;

// JSON-RPC error codes (https://www.jsonrpc.org/specification#error_object).
export const RpcErrorCode = {
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
} as const;

export class RpcError extends Error {
  readonly code: number;
  readonly data?: unknown;
  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.name = "RpcError";
    this.code = code;
    this.data = data;
  }
}

export function isJsonRpcRequest(value: unknown): value is JsonRpcRequest {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.jsonrpc === JSONRPC_VERSION &&
    typeof v.method === "string" &&
    "id" in v
  );
}

export function isJsonRpcNotification(
  value: unknown,
): value is JsonRpcNotification {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    v.jsonrpc === JSONRPC_VERSION &&
    typeof v.method === "string" &&
    !("id" in v)
  );
}

export function rpcSuccess<T>(id: JsonRpcId, result: T): JsonRpcSuccess<T> {
  return { jsonrpc: JSONRPC_VERSION, id, result };
}

export function rpcError(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcError {
  return {
    jsonrpc: JSONRPC_VERSION,
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}
