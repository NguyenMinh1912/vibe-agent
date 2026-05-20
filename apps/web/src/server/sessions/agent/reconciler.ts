import "server-only";

import { findSessionsByAgentRunStatus } from "../session.repository";

import { AgentRunner } from "./runner";
import { updateSessionAndPublish } from "./session-state";

/**
 * Mark every still-"running" session as failed at startup. SDK runs
 * live in the owning process (`apps/host` when paired, the web app
 * otherwise) and cannot survive a restart — there's nothing to
 * reattach to. The CLI path that used to reattach via tmux is gone
 * (VIBE-178 Phase 4b).
 *
 * Pass `hostId` to scope the pass to one host; without it every row
 * is considered. The runner is consulted to skip rows whose chunks
 * are still being drained locally, which can happen if the reconciler
 * fires during a reconnect handshake before the prior consumer has
 * exited.
 */
export async function reconcileRunningSessions(deps: {
  runner: AgentRunner;
  hostId?: string | null;
}): Promise<void> {
  const rows = await findSessionsByAgentRunStatus("running", deps.hostId);
  if (rows.length === 0) return;

  for (const row of rows) {
    if (deps.runner.isRunning(row.id)) continue;
    try {
      await updateSessionAndPublish(row.id, {
        agentRunStatus: "failed",
        currentTask: null,
      });
      console.log(`[reconciler] marked orphaned agent run ${row.id} as failed`);
    } catch (err) {
      console.error(
        `[reconciler] failed to mark orphaned agent run ${row.id}`,
        err,
      );
    }
  }
}
