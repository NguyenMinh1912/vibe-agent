import "server-only";

import type { AgentEventDTO } from "@/lib/validations/session-schema";

import {
  insertAgentEvent,
  listAgentEvents,
  nextAgentSeq,
} from "../agent.repository";

import type { IAgentEventBus, IAgentEventStore } from "./agent.types";

// Per-session write queue. nextAgentSeq() is MAX(seq)+1, so concurrent
// persists during a fast NDJSON burst can read the same MAX and collide
// on seq — which then breaks React keys downstream. Chain writes so seq
// allocation and insert happen one at a time per session.
export class AgentEventStore implements IAgentEventStore {
  private readonly writeQueues = new Map<string, Promise<void>>();

  constructor(private readonly bus: IAgentEventBus) {}

  // ndjsonOffset, when provided, is persisted in the same transaction
  // as the event insert so the resume offset never points past an
  // event that wasn't actually stored.
  async append(
    sessionId: string,
    rawEvent: unknown,
    ndjsonOffset?: number,
  ): Promise<void> {
    const prev = this.writeQueues.get(sessionId) ?? Promise.resolve();
    const next = prev.then(async () => {
      const seq = await nextAgentSeq(sessionId);
      const row = await insertAgentEvent(
        {
          sessionId,
          seq,
          event: rawEvent as object,
        },
        ndjsonOffset,
      );
      this.bus.broadcast(sessionId, {
        id: row.id,
        seq: row.seq,
        event: row.event,
        createdAt: row.createdAt.toISOString(),
      });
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
}
