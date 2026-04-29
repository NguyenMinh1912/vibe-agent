import "server-only";

import { existsSync, readFileSync } from "node:fs";

import {
  findSessionsByAgentRunStatus,
} from "../session.repository";
import { tmuxHasSession } from "../tmux";

import type { IAgentEventStore } from "./agent.types";
import { runPaths } from "./process-launcher";
import { AgentRunner } from "./runner";
import { updateSessionAndPublish } from "./session-state";

// Walks every session still flagged as agentRunStatus='running' and
// reconciles it against the world: re-attach if the agent is still alive
// in tmux, finalise if its exit sentinel landed while we were down, or
// mark failed otherwise. Called once at server boot.
export async function reconcileRunningSessions(deps: {
  runner: AgentRunner;
  store: IAgentEventStore;
}): Promise<void> {
  const rows = await findSessionsByAgentRunStatus("running");
  if (rows.length === 0) return;

  for (const row of rows) {
    // Legacy rows from before tmux names were persisted fall back to the
    // historical `vibeag-<sessionId8>` shape; new rows always have a name
    // saved by the runner, so the fallback is best-effort only.
    const tmuxName =
      row.agentTmuxSessionName ?? `vibeag-${row.id.slice(0, 8)}`;
    try {
      await reconcileOne({
        sessionId: row.id,
        issueId: row.issueId,
        agentId: row.agentId,
        tmuxName,
        ndjsonOffset: row.agentNdjsonOffset,
        runner: deps.runner,
        store: deps.store,
      });
    } catch (err) {
      console.error(
        `[reconciler] failed to reconcile session ${row.id}`,
        err,
      );
    }
  }
}

async function reconcileOne(args: {
  sessionId: string;
  issueId: string;
  agentId: string | null;
  tmuxName: string;
  ndjsonOffset: number;
  runner: AgentRunner;
  store: IAgentEventStore;
}): Promise<void> {
  const { sessionId, issueId, agentId, tmuxName, ndjsonOffset, runner, store } =
    args;
  const paths = runPaths(sessionId);

  if (await tmuxHasSession(tmuxName)) {
    // Agent is still running — pick the NDJSON tail back up from the
    // last byte we'd already persisted, so we don't replay events
    // that are already in session_agent_events.
    runner.reattach({
      sessionId,
      issueId,
      agentId,
      tmuxName,
      ndjsonOffset,
      ...paths,
    });
    return;
  }

  if (existsSync(paths.exitPath)) {
    // Run finished while we were down; replay any tail-end events
    // past ndjsonOffset and post the finish comment.
    let exitCode: number | null = null;
    try {
      const raw = readFileSync(paths.exitPath, "utf8").trim();
      const parsed = Number.parseInt(raw, 10);
      exitCode = Number.isFinite(parsed) ? parsed : null;
    } catch {
      exitCode = null;
    }
    await runner.finalizeAfterCrash({
      sessionId,
      issueId,
      agentId,
      exitCode,
      ndjsonOffset,
      ...paths,
    });
    return;
  }

  // Tmux is gone, no exit sentinel — the agent process was lost (OOM,
  // host reboot, manual `tmux kill-server`). Surface that as a failed
  // run rather than leaving the row stuck in "running" forever.
  await store.append(sessionId, {
    type: "error",
    message: "Agent process lost during server restart",
  });
  await updateSessionAndPublish(sessionId, { agentRunStatus: "failed" });
}
