import "server-only";

import { getHostClient } from "@/server/host";

import { findSessionsByAgentRunStatus } from "../session.repository";

import { AgentRunner } from "./runner";
import { updateSessionAndPublish } from "./session-state";

/**
 * Mark every still-"running" session as failed at startup. SDK runs
 * live in the owning process (`apps/host` when paired, the web app
 * otherwise) and cannot survive a restart of THAT process — there's
 * nothing to reattach to. The CLI path that used to reattach via tmux
 * is gone (VIBE-178 Phase 4b).
 *
 * Pass `hostId` to scope the pass to one host; without it every row
 * is considered.
 *
 * A web restart, however, does not kill runs owned by a paired host —
 * the host process keeps them alive. This pass runs on the web side
 * when a host (re)connects, so before failing a row we ask the owning
 * host which sessions it's still tracking and skip those; otherwise a
 * web restart would wrongly fail live host sessions (VIBE-274). The
 * local runner is also consulted to skip rows whose chunks are still
 * being drained here during a reconnect handshake.
 */
export async function reconcileRunningSessions(deps: {
  runner: AgentRunner;
  hostId?: string | null;
}): Promise<void> {
  const rows = await findSessionsByAgentRunStatus("running", deps.hostId);
  if (rows.length === 0) return;

  // Ask the owning runtime which runs it's still tracking. When the
  // host restarted (its in-memory controllers are gone) this comes
  // back empty and the rows below get failed as before. If we can't
  // reach the host we bail entirely rather than risk failing sessions
  // that are still alive.
  let activeOnHost: Set<string>;
  try {
    const runs = await getHostClient(deps.hostId).listActiveAgentRuns();
    activeOnHost = new Set(runs.map((r) => r.sessionId));
  } catch (err) {
    console.error(
      `[reconciler] could not list active runs (host ${
        deps.hostId ?? "in-process"
      }); skipping to avoid failing live sessions`,
      err,
    );
    return;
  }

  for (const row of rows) {
    if (deps.runner.isRunning(row.id)) continue;
    if (activeOnHost.has(row.id)) continue;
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
