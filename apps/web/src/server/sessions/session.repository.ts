import "server-only";

import { and, desc, eq, isNotNull } from "drizzle-orm";

import { db } from "@/lib/db";
import { agents } from "@/lib/db/schema/agents";
import { issues } from "@/lib/db/schema/issues";
import {
  sessions,
  type NewSession,
  type Session,
} from "@/lib/db/schema/sessions";

export type SessionWithAgent = {
  session: Session;
  agentName: string | null;
  agentIcon: string | null;
  // Backing agent's MCP allowlist (null for sessions with no agent). Lets
  // callers flag which session is an orchestrator without a second lookup.
  agentAllowedTools: string[] | null;
};

// Joins the agents table so callers can label sessions with the backing
// agent's name/icon (LEFT join — sessions without an agent come back null).
export async function listSessionsByIssue(
  issueId: string,
): Promise<SessionWithAgent[]> {
  return db
    .select({
      session: sessions,
      agentName: agents.name,
      agentIcon: agents.icon,
      agentAllowedTools: agents.mcpAllowedTools,
    })
    .from(sessions)
    .leftJoin(agents, eq(sessions.agentId, agents.id))
    .where(eq(sessions.issueId, issueId))
    .orderBy(desc(sessions.createdAt));
}

// Sessions of an issue with an outstanding AskUserQuestion prompt. Used to
// clear the pending-question dot when the user views the issue/session.
export async function findSessionsWithPendingQuestionByIssue(
  issueId: string,
): Promise<Session[]> {
  return db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.issueId, issueId),
        isNotNull(sessions.pendingQuestionAt),
      ),
    );
}

// Most recently updated agent session for the issue. Drives the agent
// status badge + current task shown on the issue list row.
export async function findLatestAgentSessionByIssue(
  issueId: string,
): Promise<Session | null> {
  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.issueId, issueId), eq(sessions.kind, "agent")))
    .orderBy(desc(sessions.updatedAt))
    .limit(1);
  return row ?? null;
}

export async function findPreviewSessionByIssue(
  issueId: string,
): Promise<Session | null> {
  const [row] = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.issueId, issueId), eq(sessions.kind, "preview")))
    .orderBy(desc(sessions.createdAt))
    .limit(1);
  return row ?? null;
}

export async function findSessionById(id: string): Promise<Session | null> {
  const [row] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.id, id))
    .limit(1);
  return row ?? null;
}

// Single session joined with its backing agent's display fields. Used by the
// realtime publish paths so streamed `session.updated` events carry the
// agent name/icon the live terminal card renders — otherwise the card falls
// back to a generic "Agent"/bot avatar until the next full refetch.
export async function findSessionWithAgentById(
  id: string,
): Promise<SessionWithAgent | null> {
  const [row] = await db
    .select({
      session: sessions,
      agentName: agents.name,
      agentIcon: agents.icon,
      agentAllowedTools: agents.mcpAllowedTools,
    })
    .from(sessions)
    .leftJoin(agents, eq(sessions.agentId, agents.id))
    .where(eq(sessions.id, id))
    .limit(1);
  return row ?? null;
}

// Most recent agent session on the given issue for the given agent. Used
// by the comment @mention trigger to decide between resuming an existing
// session and starting a fresh one.
export async function findLatestAgentSessionByAgent(
  issueId: string,
  agentId: string,
): Promise<Session | null> {
  const [row] = await db
    .select()
    .from(sessions)
    .where(
      and(
        eq(sessions.issueId, issueId),
        eq(sessions.agentId, agentId),
        eq(sessions.kind, "agent"),
      ),
    )
    .orderBy(desc(sessions.createdAt))
    .limit(1);
  return row ?? null;
}

export async function insertSession(data: NewSession): Promise<Session> {
  const [row] = await db.insert(sessions).values(data).returning();
  if (!row) throw new Error("Failed to insert session");
  return row;
}

export async function updateSession(
  id: string,
  patch: Partial<NewSession>,
): Promise<Session | null> {
  const [row] = await db
    .update(sessions)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(sessions.id, id))
    .returning();
  return row ?? null;
}

export async function deleteSession(id: string): Promise<boolean> {
  const rows = await db
    .delete(sessions)
    .where(eq(sessions.id, id))
    .returning({ id: sessions.id });
  return rows.length > 0;
}

export async function findSessionsByAgentRunStatus(
  status: Session["agentRunStatus"],
  hostId?: string | null,
): Promise<Session[]> {
  const where =
    hostId == null
      ? eq(sessions.agentRunStatus, status)
      : and(
          eq(sessions.agentRunStatus, status),
          eq(sessions.hostId, hostId),
        );
  return db.select().from(sessions).where(where);
}

export async function listAllSessions(): Promise<
  Array<{
    session: Session;
    issueTitle: string;
    issueStatus: string;
    issueProjectId: string;
  }>
> {
  const rows = await db
    .select({
      session: sessions,
      issueTitle: issues.title,
      issueStatus: issues.status,
      issueProjectId: issues.projectId,
    })
    .from(sessions)
    .innerJoin(issues, eq(sessions.issueId, issues.id))
    .orderBy(desc(sessions.createdAt));
  return rows;
}
