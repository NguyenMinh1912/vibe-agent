import "server-only";

import { findSessionsByAgentRunStatus } from "../session.repository";

import { runPaths } from "./process-launcher";
import { AgentRunner } from "./runner";

/**
 * Walks every session still flagged as agentRunStatus='running' and
 * reconciles it against the world. Called once at server boot.
 *
 * Pre-Phase-5 the reconciler branched three ways (alive in tmux,
 * dead-with-exit-sentinel, lost) and read the host filesystem
 * directly. With the agent-output stream now handling all three
 * scenarios uniformly — its exit-poll detects sentinel-vs-tmux-gone
 * within 500ms and emits the right exit chunk — we just `attachToOutput`
 * for every running row and let the runner's exit handler finalise
 * with the correct status.
 */
export async function reconcileRunningSessions(deps: {
  runner: AgentRunner;
}): Promise<void> {
  const rows = await findSessionsByAgentRunStatus("running");
  if (rows.length === 0) return;

  for (const row of rows) {
    // Legacy rows from before tmux names were persisted fall back to
    // the historical `vibeag-<sessionId8>` shape; new rows always have
    // a name saved by the runner.
    const tmuxName =
      row.agentTmuxSessionName ?? `vibeag-${row.id.slice(0, 8)}`;
    try {
      deps.runner.attachToOutput({
        sessionId: row.id,
        issueId: row.issueId,
        agentId: row.agentId,
        tmuxName,
        ndjsonOffset: row.agentNdjsonOffset,
        ...runPaths(row.id),
      });
    } catch (err) {
      console.error(
        `[reconciler] failed to reconcile session ${row.id}`,
        err,
      );
    }
  }
}
