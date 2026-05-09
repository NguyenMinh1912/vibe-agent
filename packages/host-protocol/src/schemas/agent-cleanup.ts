import { z } from "zod";

/**
 * Delete the per-run /tmp files (NDJSON, err, exit, script, prompt,
 * mcp.json). The web runner calls this from `finalize()` once it's
 * read stderr / metadata out of the agent-events run_status chunk.
 * Host tolerates missing paths.
 */
export const AgentCleanupRequestSchema = z.object({
  paths: z.array(z.string().min(1)).max(32),
});
export type AgentCleanupRequest = z.infer<typeof AgentCleanupRequestSchema>;
