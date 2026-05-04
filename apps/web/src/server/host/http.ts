import "server-only";

import {
  HealthResponseSchema,
  ListRunningSessionsResponseSchema,
  PROTOCOL_VERSION,
} from "@vibe/host-protocol";

import { ApiError } from "@/lib/api";

import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";

/**
 * HTTP-backed {@link HostClient}. Methods listed in this file go over the
 * wire to the host service; everything else falls through to the existing
 * in-process implementation.
 *
 * As more modules move into the host service in later phases, additional
 * methods get reimplemented here and removed from the in-process impl.
 */
export function createHttpHostClient(opts: {
  baseUrl: string;
  token: string;
}): HostClient {
  const baseUrl = opts.baseUrl.replace(/\/$/, "");
  const headers: Record<string, string> = {
    authorization: `Bearer ${opts.token}`,
    "content-type": "application/json",
    "x-host-protocol-version": PROTOCOL_VERSION,
  };

  async function get<T>(
    path: string,
    parse: (raw: unknown) => T,
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method: "GET",
        headers,
        // The host runs alongside the web app on the same trusted network,
        // but if the process is hung we still don't want to hold an HTTP
        // connection open forever.
        signal: AbortSignal.timeout(10_000),
      });
    } catch (err) {
      throw ApiError.internal(
        `host service unreachable: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (res.status === 426) {
      throw ApiError.internal(
        `host service requires a different protocol version (sent ${PROTOCOL_VERSION})`,
      );
    }
    if (!res.ok) {
      throw ApiError.internal(
        `host service responded ${res.status} ${res.statusText}`,
      );
    }
    const raw = await res.json();
    return parse(raw);
  }

  return {
    ...inProcessHostClient,

    health: () => get("/v1/health", (raw) => HealthResponseSchema.parse(raw)),
    listRunningSessions: () =>
      get("/v1/sessions/running", (raw) =>
        ListRunningSessionsResponseSchema.parse(raw),
      ),
  };
}
