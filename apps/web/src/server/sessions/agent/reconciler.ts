import "server-only";

import { getHostClient, withHostContext } from "@/server/host";

import { findSessionsByAgentRunStatus } from "../session.repository";

import { runPaths } from "./process-launcher";
import { AgentRunner } from "./runner";
import { updateSessionAndPublish } from "./session-state";

/**
 * Walks every session still flagged as agentRunStatus='running' and
 * tells the host runtime "this tmux is still alive, track it again",
 * then re-subscribes to the agent-events stream from the last persisted
 * NDJSON offset. Called at web startup and again whenever a host agent
 * (re)connects to the WS link — the boot pass races the host's dial,
 * so the host-reconnect pass is what actually re-attaches sessions in
 * the common restart case.
 *
 * Pass `hostId` to scope the pass to one host; without it every row
 * is considered. The runner is idempotent — rows already attached in
 * the in-process registry are skipped, so a reconnect-driven pass
 * can't race the boot pass into double-subscribing.
 *
 * The host is the source of truth for the run lifecycle now: if the
 * tmux is gone, the agent-events handler's exit-poll catches it within
 * 500ms and emits a `run_status` chunk with reason="tmux_gone", which
 * finalises the session row appropriately.
 */
export async function reconcileRunningSessions(deps: {
  runner: AgentRunner;
  hostId?: string | null;
}): Promise<void> {
  const rows = await findSessionsByAgentRunStatus("running", deps.hostId);
  if (rows.length === 0) return;

  for (const row of rows) {
    // Re-attach is idempotent on the host side, but the in-process
    // runner registry would happily spawn a second consumer IIFE for
    // the same sessionId — skip rows already attached locally so a
    // reconnect-driven pass doesn't fight the boot pass.
    if (deps.runner.isRunning(row.id)) continue;

    // Each session is sticky to the host it was started on. The
    // reconciler runs in a background scope (no request), so we resolve
    // the per-row HostClient explicitly and wrap both calls in
    // `withHostContext` — the runner's attachToRun spawns an async IIFE
    // that re-reads `getHostClient()` later (streamAgentRun, sendInput,
    // scm.autoCommit), and those have to land on the same host.
    const hostId = row.hostId ?? null;
    const ctx = { client: getHostClient(hostId), hostId };

    // Legacy rows from before tmux names were persisted fall back to
    // the historical `vibeag-<sessionId8>` shape; new rows always have
    // a name saved by the runner.
    const tmuxName =
      row.agentTmuxSessionName ?? `vibeag-${row.id.slice(0, 8)}`;

    // SDK runs (VIBE-178) don't survive a host restart — the SDK
    // runner is in-process and dies with the host. Mark them failed
    // here instead of trying to reattach a tmux that never existed.
    if (tmuxName.startsWith("vibesdk-")) {
      try {
        await updateSessionAndPublish(row.id, {
          agentRunStatus: "failed",
          currentTask: null,
        });
        console.log(`[reconciler] marked orphaned SDK run ${row.id} as failed`);
      } catch (err) {
        console.error(
          `[reconciler] failed to mark orphaned SDK run ${row.id}`,
          err,
        );
      }
      continue;
    }

    const paths = runPaths(row.id);
    try {
      await withHostContext(ctx, async () => {
        // Re-register on the host first so cancel + active-list can
        // find this session by id; idempotent if it's already
        // registered.
        await ctx.client.reattachAgentRun({
          sessionId: row.id,
          tmuxName,
          ndjsonPath: paths.ndjsonPath,
          errPath: paths.errPath,
          exitPath: paths.exitPath,
          scriptPath: paths.scriptPath,
          promptPath: paths.promptPath,
          mcpConfigPath: paths.mcpConfigPath,
          systemPromptPath: paths.systemPromptPath,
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
            paths.systemPromptPath,
          ],
        });
      });
      console.log(`[reconciler] re-attached session ${row.id}`);
    } catch (err) {
      console.error(
        `[reconciler] failed to reconcile session ${row.id}`,
        err,
      );
    }
  }
}
