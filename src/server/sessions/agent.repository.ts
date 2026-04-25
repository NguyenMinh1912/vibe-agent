import "server-only";

import { asc, eq, max } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  sessionAgentEvents,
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

export async function insertAgentEvent(
  data: NewSessionAgentEvent,
): Promise<SessionAgentEvent> {
  const [row] = await db.insert(sessionAgentEvents).values(data).returning();
  if (!row) throw new Error("Failed to insert agent event");
  return row;
}
