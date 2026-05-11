import "server-only";

import {
  BrowseFolderResponseSchema,
  type BrowseFolderRequest,
} from "@vibe/host-protocol";

import { ApiError } from "@/lib/api";
import {
  getHostConnectionRegistry,
  HostDisconnectedError,
  HostRpcError,
  HostRpcTimeoutError,
} from "@/server/host-agent/registry";

import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";

/**
 * HostClient that routes RPCs over the WebSocket the host opened to
 * this web app. Constructed lazily — each method resolves the active
 * connection at call time so adapter instances survive disconnect /
 * reconnect cycles.
 *
 * Methods not yet ported fall through to `inProcessHostClient`. Once
 * every HostClient method has a WS-RPC implementation here the legacy
 * inbound HTTP server in `apps/host` can be deleted (the M2 → M3
 * cleanup step).
 */
export function createWsRpcHostClient(hostId: string): HostClient {
  function requireConnection() {
    const conn = getHostConnectionRegistry().get(hostId);
    if (!conn) {
      throw ApiError.unprocessable(
        `Host is not connected. Start the local agent or pick a different host.`,
      );
    }
    return conn;
  }

  async function rpc<T>(method: string, params: unknown): Promise<T> {
    const conn = requireConnection();
    try {
      return await conn.callRpc<T>(method, params);
    } catch (err) {
      throw translateError(err);
    }
  }

  return {
    ...inProcessHostClient,

    browseFolder: async (input) => {
      const body: BrowseFolderRequest = { path: input.path };
      const raw = await rpc("filesystem.browse", body);
      return BrowseFolderResponseSchema.parse(raw);
    },
  };
}

/**
 * Map the registry's typed errors onto `ApiError` so route handlers
 * return a useful status code and message instead of a generic 500.
 * Errors thrown by the host itself (`HostRpcError`) carry a code we
 * already mirror in `ApiError`, so reuse it.
 */
function translateError(err: unknown): Error {
  if (err instanceof HostDisconnectedError) {
    return ApiError.unprocessable(
      "Host disconnected while the request was in flight",
    );
  }
  if (err instanceof HostRpcTimeoutError) {
    return ApiError.internal(err.message);
  }
  if (err instanceof HostRpcError) {
    const factory =
      HOST_RPC_CODE_TO_API[err.code as keyof typeof HOST_RPC_CODE_TO_API] ??
      "internal";
    return ApiError[factory](err.message);
  }
  if (err instanceof Error) return err;
  return new Error(String(err));
}

const HOST_RPC_CODE_TO_API = {
  bad_request: "badRequest",
  unauthorized: "unauthorized",
  forbidden: "forbidden",
  not_found: "notFound",
  conflict: "conflict",
  unprocessable: "unprocessable",
  internal: "internal",
} as const;
