import "server-only";

import { asc, eq, max } from "drizzle-orm";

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
