import "server-only";

import type { Actor } from "@/lib/api";

import {
  DEFAULT_PROTOCOL_VERSION,
  isJsonRpcNotification,
  isJsonRpcRequest,
  type JsonRpcRequest,
  type JsonRpcResponse,
  RpcError,
  RpcErrorCode,
  rpcError,
  rpcSuccess,
  SERVER_INFO,
  SUPPORTED_PROTOCOL_VERSIONS,
} from "./protocol";
import { callTool, listMergedTools } from "./tools";

// Capabilities advertised in the initialize response. We only support
// tools/list + tools/call; no resources, prompts, sampling, or roots.
const SERVER_CAPABILITIES = {
  tools: { listChanged: false },
};

function pickProtocolVersion(requested: unknown): string {
  if (
    typeof requested === "string" &&
    (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
  ) {
    return requested;
  }
  return DEFAULT_PROTOCOL_VERSION;
}

async function dispatch(
  actor: Actor,
  request: JsonRpcRequest,
): Promise<unknown> {
  const params =
    request.params && typeof request.params === "object"
      ? (request.params as Record<string, unknown>)
      : {};

  switch (request.method) {
    case "initialize": {
      return {
        protocolVersion: pickProtocolVersion(params.protocolVersion),
        capabilities: SERVER_CAPABILITIES,
        serverInfo: SERVER_INFO,
      };
    }
    case "ping":
      return {};
    case "tools/list":
      return { tools: await listMergedTools(actor) };
    case "tools/call": {
      const name = params.name;
      if (typeof name !== "string") {
        throw new RpcError(
          RpcErrorCode.INVALID_PARAMS,
          "tools/call requires a string `name`",
        );
      }
      return callTool(actor, name, params.arguments);
    }
    default:
      throw new RpcError(
        RpcErrorCode.METHOD_NOT_FOUND,
        `Method not found: ${request.method}`,
      );
  }
}

/**
 * Handle a single JSON-RPC message. Returns a response when the message is
 * a request, or `null` when it is a notification (notifications must not
 * elicit a response per the JSON-RPC 2.0 spec).
 */
export async function handleMessage(
  actor: Actor,
  message: unknown,
): Promise<JsonRpcResponse | null> {
  if (isJsonRpcNotification(message)) {
    // We don't react to notifications today (e.g. notifications/initialized,
    // notifications/cancelled). Acknowledge by returning no response.
    return null;
  }

  if (!isJsonRpcRequest(message)) {
    return rpcError(
      null,
      RpcErrorCode.INVALID_REQUEST,
      "Invalid JSON-RPC request",
    );
  }

  try {
    const result = await dispatch(actor, message);
    return rpcSuccess(message.id, result);
  } catch (err) {
    if (err instanceof RpcError) {
      return rpcError(message.id, err.code, err.message, err.data);
    }
    if (process.env.NODE_ENV !== "production") {
      console.error("[mcp] internal error", err);
    }
    const message2 =
      err instanceof Error ? err.message : "Internal server error";
    return rpcError(message.id, RpcErrorCode.INTERNAL_ERROR, message2);
  }
}
