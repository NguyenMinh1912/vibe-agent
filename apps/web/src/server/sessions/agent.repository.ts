import "server-only";

import { and, asc, desc, eq, lt, max } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  sessionAgentEvents,
  sessions,
  type NewSessionAgentEvent,
  type SessionAgentEvent,
} from "@/lib/db/schema/sessions";

export async function listAgentEvents(
  sessionId: string,
): Promise<SessionAgentEvent[]> {
  return db
    .select()
    .from(sessionAgentEvents)
    .where(eq(sessionAgentEvents.sessionId, sessionId))
    .orderBy(asc(sessionAgentEvents.seq));
}

// Pull the newest `limit` events with seq < beforeSeq (or simply the newest
// `limit` when no cursor is given). Returns rows in DESC order; callers
// reverse if they want them oldest-first. Fetches `limit + 1` so the caller
// can tell whether more older events exist without a separate count query.
export async function listAgentEventsPage(
  sessionId: string,
  limit: number,
  beforeSeq?: number,
): Promise<{ rows: SessionAgentEvent[]; hasMore: boolean }> {
  const where =
    beforeSeq === undefined
      ? eq(sessionAgentEvents.sessionId, sessionId)
      : and(
          eq(sessionAgentEvents.sessionId, sessionId),
          lt(sessionAgentEvents.seq, beforeSeq),
        );
  const rows = await db
    .select()
    .from(sessionAgentEvents)
    .where(where)
    .orderBy(desc(sessionAgentEvents.seq))
    .limit(limit + 1);
  const hasMore = rows.length > limit;
  return { rows: hasMore ? rows.slice(0, limit) : rows, hasMore };
}

export async function nextAgentSeq(sessionId: string): Promise<number> {
  const [row] = await db
    .select({ value: max(sessionAgentEvents.seq) })
    .from(sessionAgentEvents)
    .where(eq(sessionAgentEvents.sessionId, sessionId));
  return (row?.value ?? -1) + 1;
}

// When ndjsonOffset is provided, the event insert and the
// sessions.agent_ndjson_offset bump happen in the same transaction.
// That keeps the offset consistent with what's been persisted, so a
// post-restart re-attach can't replay an event that's already in the DB
// nor skip an event that was never stored.
export async function insertAgentEvent(
  data: NewSessionAgentEvent,
  ndjsonOffset?: number,
): Promise<SessionAgentEvent> {
  if (ndjsonOffset === undefined) {
    const [row] = await db.insert(sessionAgentEvents).values(data).returning();
    if (!row) throw new Error("Failed to insert agent event");
    return row;
  }
  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(sessionAgentEvents)
      .values(data)
      .returning();
    if (!row) throw new Error("Failed to insert agent event");
    await tx
      .update(sessions)
      .set({ agentNdjsonOffset: ndjsonOffset, updatedAt: new Date() })
      .where(eq(sessions.id, data.sessionId));
    return row;
  });
}
