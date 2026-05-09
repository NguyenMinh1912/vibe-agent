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

/**
 * Idempotent agent-event insert.
 *
 * - When `ndjsonOffset` is provided, the row insert and the
 *   sessions.agent_ndjson_offset bump happen in the same transaction
 *   so the offset is never set past an event that wasn't actually
 *   stored.
 * - Conflicts on (event_id) and (session_id, seq) are silently skipped,
 *   which lets the WS dual-write path and the outbox-ingest path
 *   coexist without producing duplicate rows. When a conflict occurs,
 *   the existing row is returned so callers downstream of "I just
 *   persisted this event" still see a row to broadcast.
 */
export async function insertAgentEvent(
  data: NewSessionAgentEvent,
  ndjsonOffset?: number,
): Promise<SessionAgentEvent> {
  const findExisting = async (
    runner: typeof db,
  ): Promise<SessionAgentEvent | undefined> => {
    if (data.eventId) {
      const [existing] = await runner
        .select()
        .from(sessionAgentEvents)
        .where(eq(sessionAgentEvents.eventId, data.eventId))
        .limit(1);
      if (existing) return existing;
    }
    const [byNatural] = await runner
      .select()
      .from(sessionAgentEvents)
      .where(
        and(
          eq(sessionAgentEvents.sessionId, data.sessionId),
          eq(sessionAgentEvents.seq, data.seq),
        ),
      )
      .limit(1);
    return byNatural;
  };

  if (ndjsonOffset === undefined) {
    const [inserted] = await db
      .insert(sessionAgentEvents)
      .values(data)
      .onConflictDoNothing()
      .returning();
    if (inserted) return inserted;
    const existing = await findExisting(db);
    if (!existing) throw new Error("Failed to insert agent event");
    return existing;
  }

  return db.transaction(async (tx) => {
    const [inserted] = await tx
      .insert(sessionAgentEvents)
      .values(data)
      .onConflictDoNothing()
      .returning();
    const row = inserted ?? (await findExisting(tx as unknown as typeof db));
    if (!row) throw new Error("Failed to insert agent event");
    await tx
      .update(sessions)
      .set({ agentNdjsonOffset: ndjsonOffset, updatedAt: new Date() })
      .where(eq(sessions.id, data.sessionId));
    return row;
  });
}
