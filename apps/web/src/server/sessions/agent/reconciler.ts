import "server-only";

import { getHostClient } from "@/server/host";

import { findSessionsByAgentRunStatus } from "../session.repository";

import { runPaths } from "./process-launcher";
import { AgentRunner } from "./runner";

/**
 * Walks every session still flagged as agentRunStatus='running' and
 * tells the host runtime "this tmux is still alive, track it again",
 * then re-subscribes to the agent-events stream from the last persisted
 * NDJSON offset. Called once at web startup.
 *
 * The host is the source of truth for the run lifecycle now: if the
 * tmux is gone, the agent-events handler's exit-poll catches it within
 * 500ms and emits a `run_status` chunk with reason="tmux_gone", which
 * finalises the session row appropriately.
 */
export async function reconcileRunningSessions(deps: {
  runner: AgentRunner;
}): Promise<void> {
  const rows = await findSessionsByAgentRunStatus("running");
  if (rows.length === 0) return;

  const host = getHostClient();

  for (const row of rows) {
    // Legacy rows from before tmux names were persisted fall back to
    // the historical `vibeag-<sessionId8>` shape; new rows always have
    // a name saved by the runner.
    const tmuxName =
      row.agentTmuxSessionName ?? `vibeag-${row.id.slice(0, 8)}`;
    const paths = runPaths(row.id);
    try {
      // Re-register on the host first so cancel + active-list can find
      // this session by id; idempotent if it's already registered.
      await host.reattachAgentRun({
        sessionId: row.id,
        tmuxName,
        ndjsonPath: paths.ndjsonPath,
        errPath: paths.errPath,
        exitPath: paths.exitPath,
        scriptPath: paths.scriptPath,
        promptPath: paths.promptPath,
        mcpConfigPath: paths.mcpConfigPath,
        fromOffset: row.agentNdjsonOffset,
      });

      deps.runner.attachToRun({
        sessionId: row.id,
        issueId: row.issueId,
        agentId: row.agentId,
        fromOffset: row.agentNdjsonOffset,
        cleanupPaths: [
          paths.ndjsonPath,
          paths.errPath,
          paths.exitPath,
          paths.scriptPath,
          paths.promptPath,
          paths.mcpConfigPath,
        ],
      });
    } catch (err) {
      console.error(
        `[reconciler] failed to reconcile session ${row.id}`,
        err,
      );
    }
  }
}
