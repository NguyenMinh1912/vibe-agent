/**
 * ProcessHost — the post-tmux replacement for spawning/managing
 * processes the host operates on behalf of the web app.
 *
 * Two backends share one `ProcessHandle` interface:
 *   - `pty`  : interactive terminals (session shells, global terminals).
 *   - `batch`: one-shot scripts (CI/CD steps, project preview).
 *
 * See `types.ts` for the surface and `registry.ts` for the singleton.
 * The plan for migrating tmux callers onto this lives in the issue
 * doc on VIBE-188.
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

/** Singleton instance. */
export const processHost: ProcessHost = createProcessHost();
