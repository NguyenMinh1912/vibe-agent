import { unlink } from "node:fs/promises";

import type { AgentCleanupRequest } from "@vibe/host-protocol";

/**
 * Best-effort delete of the per-run /tmp files. Missing paths are
 * tolerated — most runs won't have a `.mcp.json`, the launcher script
 * may have been replaced by a re-run, etc.
 *
 * The web side calls this from `finalize()` once it's done extracting
 * stderr and run metadata from the exit chunk.
 */
export async function cleanupAgentRun(input: AgentCleanupRequest): Promise<void> {
  await Promise.all(
    input.paths.map((p) =>
      unlink(p).catch(() => {
        // ignore — file may already be gone
      }),
    ),
  );
}
