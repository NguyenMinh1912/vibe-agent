import "server-only";

import { inProcessHostClient } from "./in-process";
import type { HostClient } from "./protocol";

export type { HostClient } from "./protocol";

/**
 * Resolve the host client to use for this process.
 *
 * Currently always returns the in-process implementation. Once the host
 * service is split out, this is the seam where an HTTP-backed client takes
 * over (selected by env var, e.g. `HOST_SERVICE_URL`).
 */
export function getHostClient(): HostClient {
  return inProcessHostClient;
}
