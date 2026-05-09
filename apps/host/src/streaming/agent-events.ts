import { AgentEventStreamParamsSchema } from "@vibe/host-protocol";

import { getController } from "../agent/runtime";

import type { StreamHandler } from "./registry";

/**
 * High-level agent run event stream. Subscribers identify the run by
 * sessionId; the host runtime resolves the run's RunController and the
 * controller hands back catch-up events from SQLite plus live updates
 * from the shared tail.
 *
 * Phase C: catch-up is sourced from the host's SQLite store, not by
 * spawning a per-subscriber tail process. That's the whole point —
 * one tail per run, persisted in SQLite, fan-out to subscribers.
 */
export const agentEventsStream: StreamHandler = (rawParams, emitter) => {
  const parsed = AgentEventStreamParamsSchema.safeParse(rawParams);
  if (!parsed.success) {
    emitter.error(
      "bad_params",
      parsed.error.issues[0]?.message ?? "Invalid agent-events params",
    );
    return;
  }
  const { sessionId, fromOffset } = parsed.data;

  const controller = getController(sessionId);
  if (!controller) {
    emitter.error("no_active_run", `no active agent run for ${sessionId}`);
    return;
  }

  controller.subscribe(
    fromOffset,
    {
      emit: (chunk) => emitter.emit(chunk),
      end: (reason) => emitter.end(reason),
    },
    emitter.signal,
  );
};
