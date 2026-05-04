import "server-only";

import { createHttpHostClient } from "./http";
import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";

export type { HostClient } from "./protocol";

let cached: HostClient | null = null;

/**
 * Resolve the host client to use for this process.
 *
 * - When `HOST_SERVICE_URL` is set, calls cross to the separate host
 *   service over HTTP (only methods that have been wired up — the rest
 *   fall through to in-process).
 * - Otherwise, returns the in-process implementation that delegates to
 *   the existing server modules.
 *
 * `HOST_SERVICE_TOKEN` must match the value the host service was started
 * with.
 */
export function getHostClient(): HostClient {
  if (cached) return cached;

  const url = process.env.HOST_SERVICE_URL?.trim();
  if (!url) {
    cached = inProcessHostClient;
    return cached;
  }

  const token = process.env.HOST_SERVICE_TOKEN?.trim();
  if (!token) {
    throw new Error(
      "HOST_SERVICE_URL is set but HOST_SERVICE_TOKEN is missing — refusing " +
        "to call the host service unauthenticated",
    );
  }

  cached = createHttpHostClient({ baseUrl: url, token });
  return cached;
}
