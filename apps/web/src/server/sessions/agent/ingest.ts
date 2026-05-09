import "server-only";

import type { AgentEventIngestEntry } from "@vibe/host-protocol";

import { ApiError } from "@/lib/api";
import {
  insertAgentEvent,
  nextAgentSeq,
} from "../agent.repository";

import { getAgentBus, getAgentStore } from "./singleton";
import { updateSessionAndPublish } from "./session-state";

// Pull the latest in-progress todo label from a TodoWrite assistant
// event, mirroring the WS path's logic in event-store.ts. Kept inline
// here so the ingest route doesn't import the store class (which owns
// its own write-queue we don't want to engage twice).
function pickTodoFromAssistantEvent(rawEvent: unknown): string | null | undefined {
  if (!rawEvent || typeof rawEvent !== "object") return undefined;
  const ev = rawEvent as { type?: unknown; message?: unknown };
  if (ev.type !== "assistant") return undefined;
  const msg = ev.message as { content?: unknown } | undefined;
  const content = msg?.content;
  if (!Array.isArray(content)) return undefined;
  let next: string | null | undefined = undefined;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (b.type !== "tool_use") continue;
    if (b.name !== "TodoWrite") continue;
    const todos = (b.input as { todos?: unknown })?.todos;
    if (!Array.isArray(todos)) continue;
    let activeNext: string | null = null;
    for (const raw of todos) {
      if (!raw || typeof raw !== "object") continue;
      const t = raw as Record<string, unknown>;
      if (t.status !== "in_progress") continue;
      const active = typeof t.activeForm === "string" ? t.activeForm.trim() : "";
      if (active) {
        activeNext = active;
        continue;
      }
      const cnt = typeof t.content === "string" ? t.content.trim() : "";
      if (cnt) activeNext = cnt;
    }
    next = activeNext;
  }
  return next;
}

/**
 * Persist a batch of host-side agent events into Postgres idempotently
 * (ON CONFLICT (event_id) DO NOTHING) and run the same downstream side
 * effects the WS dual-write path runs: broadcast on the in-memory bus
 * for browser SSE, and refresh `sessions.current_task` when the event
 * is a TodoWrite that updated the active todo.
 *
 * Returns the list of event ids the relay can mark delivered. We
 * accept everything in the batch — duplicates are silently skipped on
 * insert, missing sessions are tolerated (FK violation reported as a
 * warning, still acked so the outbox prunes the row), and
 * unique-constraint conflicts on (session_id, seq) reuse the existing
 * row. The relay's responsibility is not to retry already-delivered
 * events.
 */
export async function ingestAgentEvents(
  batch: AgentEventIngestEntry[],
): Promise<{ accepted: string[] }> {
  const bus = getAgentBus();
  const store = getAgentStore();
  // touch store so its singleton is constructed; the ingest path doesn't
  // funnel through its write-queue (the host's seq is authoritative
  // here) but we still want the same module instance.
  void store;

  const accepted: string[] = [];

  // Process serially so per-session side-effects (currentTask refresh,
  // bus broadcast order) match arrival order. The host's outbox sends
  // batches that are already seq-ordered.
  for (const entry of batch) {
    let row;
    try {
      // Use the host's seq directly — it's per-session monotonic and
      // matches the WS path's seq assignment, so the (session_id, seq)
      // unique constraint dedupes if the WS path got there first.
      row = await insertAgentEvent({
        sessionId: entry.sessionId,
        seq: entry.seq,
        event: entry.payload as object,
        eventId: entry.eventId,
        createdAt: new Date(entry.createdAt),
      });
    } catch (err) {
      // FK violation (session deleted): still ack so the outbox prunes.
      // Anything else: log + skip; relay will retry on next tick.
      const msg = err instanceof Error ? err.message : String(err);
      const isFkError = msg.includes("violates foreign key");
      if (isFkError) {
        accepted.push(entry.eventId);
        continue;
      }
      console.error("[ingest] failed to insert agent event", {
        eventId: entry.eventId,
        sessionId: entry.sessionId,
        err: msg,
      });
      continue;
    }

    accepted.push(entry.eventId);

    // Bus broadcast for SSE subscribers. seq comes from the persisted
    // row (matches host) so client-side ordering is consistent across
    // the WS dual-write and the ingest paths.
    bus.broadcast(entry.sessionId, {
      id: row.id,
      seq: row.seq,
      event: row.event,
      createdAt: row.createdAt.toISOString(),
    });

    const nextTask = pickTodoFromAssistantEvent(entry.payload);
    if (nextTask !== undefined) {
      try {
        await updateSessionAndPublish(entry.sessionId, {
          currentTask: nextTask,
        });
      } catch (err) {
        console.error(
          "[ingest] failed to update session currentTask",
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  // Touch nextAgentSeq so its existence is preserved even when not
  // imported elsewhere — kept around for the ws path; pruning it lives
  // in Phase E.
  void nextAgentSeq;

  return { accepted };
}

export function assertHostIngestAuthorized(req: Request): void {
  const expected = process.env.HOST_SERVICE_TOKEN?.trim();
  if (!expected) {
    throw ApiError.internal(
      "HOST_SERVICE_TOKEN is not configured — ingest endpoint is disabled",
    );
  }
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match || match[1] !== expected) {
    throw ApiError.unauthorized("invalid host bearer token");
  }
}
