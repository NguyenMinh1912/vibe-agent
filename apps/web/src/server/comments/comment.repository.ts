import "server-only";

import { and, asc, eq, isNotNull } from "drizzle-orm";

import { db } from "@/lib/db";
import { agents, type Agent } from "@/lib/db/schema/agents";
import {
  comments,
  type Comment,
  type NewComment,
} from "@/lib/db/schema/comments";
import { sessions } from "@/lib/db/schema/sessions";
import { users, type User } from "@/lib/db/schema/users";
import type { AgentRunStatus } from "@/lib/validations/session-schema";

export type CommentWithAuthor = Comment & {
  user: Pick<User, "id" | "name" | "email"> | null;
  agent: Pick<Agent, "id" | "name" | "icon"> | null;
  // Live status of the linked agent session, if any. Null when the
  // comment isn't tied to a session, or the session row was deleted.
  sessionStatus: AgentRunStatus | null;
};

const SELECT_FIELDS = {
  id: comments.id,
  issueId: comments.issueId,
  actorType: comments.actorType,
  type: comments.type,
  authorId: comments.authorId,
  agentId: comments.agentId,
  sessionId: comments.sessionId,
  parentId: comments.parentId,
  content: comments.content,
  data: comments.data,
  createdAt: comments.createdAt,
  updatedAt: comments.updatedAt,
  userName: users.name,
  userEmail: users.email,
  agentName: agents.name,
  agentIcon: agents.icon,
  sessionStatus: sessions.agentRunStatus,
} as const;

type Row = {
  id: string;
  issueId: string;
  actorType: "user" | "agent";
  type: "comment" | "agent_question_comment";
  authorId: string | null;
  agentId: string | null;
  sessionId: string | null;
  parentId: string | null;
  content: string;
  data: string | null;
  createdAt: Date;
  updatedAt: Date;
  userName: string | null;
  userEmail: string | null;
  agentName: string | null;
  agentIcon: string | null;
  sessionStatus: AgentRunStatus | null;
};

function toCommentWithAuthor(row: Row): CommentWithAuthor {
  return {
    id: row.id,
    issueId: row.issueId,
    actorType: row.actorType,
    type: row.type,
    authorId: row.authorId,
    agentId: row.agentId,
    sessionId: row.sessionId,
    parentId: row.parentId,
    content: row.content,
    data: row.data,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    user:
      row.authorId && row.userName !== null && row.userEmail !== null
        ? { id: row.authorId, name: row.userName, email: row.userEmail }
        : null,
    agent:
      row.agentId && row.agentName !== null
        ? { id: row.agentId, name: row.agentName, icon: row.agentIcon }
        : null,
    sessionStatus: row.sessionStatus,
  };
}

export async function listCommentsByIssue(
  issueId: string,
): Promise<CommentWithAuthor[]> {
  const rows = await db
    .select(SELECT_FIELDS)
    .from(comments)
    .leftJoin(users, eq(comments.authorId, users.id))
    .leftJoin(agents, eq(comments.agentId, agents.id))
    .leftJoin(sessions, eq(comments.sessionId, sessions.id))
    .where(eq(comments.issueId, issueId))
    .orderBy(asc(comments.createdAt));

  return rows.map(toCommentWithAuthor);
}

export async function findCommentWithAuthorById(
  id: string,
): Promise<CommentWithAuthor | null> {
  const [row] = await db
    .select(SELECT_FIELDS)
    .from(comments)
    .leftJoin(users, eq(comments.authorId, users.id))
    .leftJoin(agents, eq(comments.agentId, agents.id))
    .leftJoin(sessions, eq(comments.sessionId, sessions.id))
    .where(eq(comments.id, id))
    .limit(1);
  if (!row) return null;
  return toCommentWithAuthor(row);
}

export async function findCommentById(id: string): Promise<Comment | null> {
  const [row] = await db
    .select()
    .from(comments)
    .where(eq(comments.id, id))
    .limit(1);
  return row ?? null;
}

export async function insertComment(data: NewComment): Promise<Comment> {
  const [row] = await db.insert(comments).values(data).returning();
  if (!row) throw new Error("Failed to insert comment");
  return row;
}

export async function updateCommentRow(
  id: string,
  patch: { content: string },
): Promise<Comment | null> {
  const [row] = await db
    .update(comments)
    .set({ content: patch.content, updatedAt: new Date() })
    .where(eq(comments.id, id))
    .returning();
  return row ?? null;
}

export async function deleteCommentRow(id: string): Promise<boolean> {
  const rows = await db
    .delete(comments)
    .where(eq(comments.id, id))
    .returning({ id: comments.id });
  return rows.length > 0;
}

// Distinct user IDs that have authored a comment on this issue. Used by
// the notification fan-out so people in the conversation get pinged
// without needing an explicit "watchers" relation.
export async function listIssueParticipantUserIds(
  issueId: string,
): Promise<string[]> {
  const rows = await db
    .selectDistinct({ authorId: comments.authorId })
    .from(comments)
    .where(
      and(
        eq(comments.issueId, issueId),
        eq(comments.actorType, "user"),
        isNotNull(comments.authorId),
      ),
    );
  return rows
    .map((r) => r.authorId)
    .filter((v): v is string => typeof v === "string");
}
