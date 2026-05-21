import "server-only";

/**
 * Web-side ProcessHost — replaces the direct tmux primitives in
 * `@/server/sessions/tmux`. Same shape as the host package's
 * `apps/host/src/process` module so Phase 6 (protocol unification)
 * collapses them into one RPC surface.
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
