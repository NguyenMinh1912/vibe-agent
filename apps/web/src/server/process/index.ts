import "server-only";

/**
 * Web-side ProcessHost — mirror of `apps/host/src/process` for the
 * in-process HostClient path.
 */

import { createProcessHost } from "./registry";
import type { ProcessHost } from "./types";

export { createProcessHost } from "./registry";
export type {
  ExitInfo,
  ProcessHandle,
  ProcessHost,
  ProcessMode,
  StartOptions,
} from "./types";

export const processHost: ProcessHost = createProcessHost();
