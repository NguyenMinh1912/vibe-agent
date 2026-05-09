import "server-only";

import type { AgentEventDTO } from "@/lib/validations/session-schema";

import {
  insertAgentEvent,
  listAgentEvents,
  listAgentEventsPage,
  nextAgentSeq,
} from "../agent.repository";

import type {
  AgentHistoryPage,
  IAgentEventBus,
  IAgentEventStore,
} from "./agent.types";
import { updateSessionAndPublish } from "./session-state";

// Pull the active todo's user-facing label out of a TodoWrite tool_use
// payload. Prefers `activeForm` ("Implementing X") so the issue list
// reads as a status line; falls back to `content` ("Implement X") when
// the agent didn't supply one. Returns null when no in-progress entry
// exists — callers use that to clear the issue's currentTask.
function extractActiveTodo(input: unknown): string | null {
  if (!input || typeof input !== "object") return null;
  const todos = (input as { todos?: unknown }).todos;
  if (!Array.isArray(todos)) return null;
  for (const raw of todos) {
    if (!raw || typeof raw !== "object") continue;
    const t = raw as Record<string, unknown>;
    if (t.status !== "in_progress") continue;
    const active = typeof t.activeForm === "string" ? t.activeForm.trim() : "";
    if (active) return active;
    const content = typeof t.content === "string" ? t.content.trim() : "";
    if (content) return content;
  }
  return null;
}

// Walk an assistant event for a TodoWrite tool_use and return the latest
// in-progress task label, or null when the agent reported no active todo
// in this message. Returns undefined when the event isn't a TodoWrite at
// all so the caller can leave the previous task in place.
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
    next = extractActiveTodo(b.input);
  }
  return next;
}

// Per-session write queue. nextAgentSeq() is MAX(seq)+1, so concurrent
// persists during a fast NDJSON burst can read the same MAX and collide
// on seq — which then breaks React keys downstream. Chain writes so seq
// allocation and insert happen one at a time per session.
export class AgentEventStore implements IAgentEventStore {
  private readonly writeQueues = new Map<string, Promise<void>>();

  constructor(private readonly bus: IAgentEventBus) {}

  // ndjsonOffset, when provided, is persisted in the same transaction
  // as the event insert so the resume offset never points past an
  // event that wasn't actually stored. eventId, when provided, lets
  // INSERT … ON CONFLICT (event_id) DO NOTHING dedupe between the WS
  // dual-write path and the outbox-ingest path; persists are idempotent
  // on the host's id either way.
  async append(
    sessionId: string,
    rawEvent: unknown,
    ndjsonOffset?: number,
    eventId?: string,
  ): Promise<void> {
    const prev = this.writeQueues.get(sessionId) ?? Promise.resolve();
    const next = prev.then(async () => {
      const seq = await nextAgentSeq(sessionId);
      const row = await insertAgentEvent(
        {
          sessionId,
          seq,
          event: rawEvent as object,
          eventId: eventId ?? null,
        },
        ndjsonOffset,
      );
      this.bus.broadcast(sessionId, {
        id: row.id,
        seq: row.seq,
        event: row.event,
        createdAt: row.createdAt.toISOString(),
      });
      const nextTask = pickTodoFromAssistantEvent(rawEvent);
      if (nextTask !== undefined) {
        // Persist the new active task so the issue list can render it
        // without scanning every agent event. We let updateSessionAndPublish
        // also fan out an issue.updated so the project issues SSE picks it
        // up live.
        try {
          await updateSessionAndPublish(sessionId, { currentTask: nextTask });
        } catch (err) {
          // Don't fail the event write if the task-update side effect breaks.
          console.error("Failed to update session currentTask", err);
        }
      }
    });
    // Swallow errors on the chained promise so one failure doesn't poison
    // every subsequent write — but still surface the error to the caller.
    const tracked = next.catch(() => {});
    this.writeQueues.set(sessionId, tracked);
    void tracked.finally(() => {
      if (this.writeQueues.get(sessionId) === tracked) {
        this.writeQueues.delete(sessionId);
      }
    });
    return next;
  }

  async history(sessionId: string): Promise<AgentEventDTO[]> {
    const rows = await listAgentEvents(sessionId);
    return rows.map((r) => ({
      id: r.id,
      seq: r.seq,
      event: r.event,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  // Pull a page of newest events (or older than `beforeSeq`) for the
  // session-detail UI to render a tail-first transcript without
  // shipping the entire history every time the panel mounts. The repo
  // returns rows newest-first; we reverse so callers can append the
  // page to a transcript that's already ordered ascending by seq.
  async historyPage(
    sessionId: string,
    limit: number,
    beforeSeq?: number,
  ): Promise<AgentHistoryPage> {
    const { rows, hasMore } = await listAgentEventsPage(
      sessionId,
      limit,
      beforeSeq,
    );
    const events = rows
      .map((r) => ({
        id: r.id,
        seq: r.seq,
        event: r.event,
        createdAt: r.createdAt.toISOString(),
      }))
      .reverse();
    return { events, hasMore };
  }
}
