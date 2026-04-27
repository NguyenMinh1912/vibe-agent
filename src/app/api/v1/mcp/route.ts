import { NextResponse } from "next/server";

import { ApiError, handler, requireActor } from "@/lib/api";
import { handleMessage } from "@/server/mcp";
import {
  RpcErrorCode,
  rpcError,
  type JsonRpcResponse,
} from "@/server/mcp/protocol";

// MCP "Streamable HTTP" transport, stateless variant. Clients POST a single
// JSON-RPC message; the server replies with a single JSON-RPC response (or
// an empty 202 for notifications). Auth is via either an API key
// (`Authorization: Bearer vibe_…`) or the standard session cookie.

export const GET = handler(async () => {
  // We don't run a server-initiated SSE stream, so reject GET upgrades
  // outright. Clients fall back to plain POST request/response.
  throw ApiError.badRequest("MCP endpoint only supports POST");
});

export const POST = handler(async (req) => {
  const actor = await requireActor(req);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonRpcResponse(
      rpcError(
        null,
        RpcErrorCode.PARSE_ERROR,
        "Request body must be valid JSON",
      ),
    );
  }

  // The 2025-03-26+ MCP revisions deprecated JSON-RPC batches over the
  // streamable HTTP transport, so reject arrays explicitly.
  if (Array.isArray(raw)) {
    return jsonRpcResponse(
      rpcError(
        null,
        RpcErrorCode.INVALID_REQUEST,
        "JSON-RPC batches are not supported on this transport",
      ),
    );
  }

  const response = await handleMessage(actor, raw);

  // Notifications produce no response. Return 202 Accepted with an empty
  // body, per the MCP transport spec.
  if (response === null) {
    return new NextResponse(null, { status: 202 });
  }

  return jsonRpcResponse(response);
});

function jsonRpcResponse(body: JsonRpcResponse): NextResponse {
  return NextResponse.json(body, {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}
