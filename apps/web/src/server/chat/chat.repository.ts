import "server-only";

import { and, asc, count, desc, eq, isNull, sql } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  chatConversations,
  chatMessages,
  type ChatConversation,
  type ChatMessage,
  type NewChatConversation,
  type NewChatMessage,
} from "@/lib/db/schema/chat-conversations";
import { issues } from "@/lib/db/schema/issues";

export type ConversationListRow = ChatConversation & {
  lastMessagePreview: string | null;
  messageCount: number;
  issueKey: string | null;
};

export async function listConversationsForUser(
  userId: string,
): Promise<ConversationListRow[]> {
  // Subquery: latest message per conversation. Filtering with the
  // window function keeps it to one query and survives 1000s of rows
  // better than N+1 fetches.
  const lastMessage = db
    .select({
      conversationId: chatMessages.conversationId,
      content: chatMessages.content,
      createdAt: chatMessages.createdAt,
      rn: sql<number>`row_number() over (partition by ${chatMessages.conversationId} order by ${chatMessages.createdAt} desc)`.as(
        "rn",
      ),
    })
    .from(chatMessages)
    .as("last_msg");

  const counts = db
    .select({
      conversationId: chatMessages.conversationId,
      total: count().as("total"),
    })
    .from(chatMessages)
    .groupBy(chatMessages.conversationId)
    .as("msg_counts");

  const rows = await db
    .select({
      conversation: chatConversations,
      preview: lastMessage.content,
      total: counts.total,
    })
    .from(chatConversations)
    .leftJoin(
      lastMessage,
      and(
        eq(lastMessage.conversationId, chatConversations.id),
        eq(lastMessage.rn, 1),
      ),
    )
    .leftJoin(
      counts,
      eq(counts.conversationId, chatConversations.id),
    )
    .where(
      and(
        eq(chatConversations.userId, userId),
        // Only free-form conversations show up in the global /chat
        // page. Project-scoped chats live in the project's chat tab
        // and are listed by listConversationsForProject.
        isNull(chatConversations.issueId),
      ),
    )
    .orderBy(desc(chatConversations.updatedAt));

  return rows.map((r) => ({
    ...r.conversation,
    lastMessagePreview: r.preview,
    messageCount: Number(r.total ?? 0),
    issueKey: null,
  }));
}

// Project-scoped equivalent of listConversationsForUser. Joins through
// the kind='conversation' issue rows so the project's chat tab can
// surface the same preview + counts shape.
export async function listConversationsForProject(
  projectId: string,
  userId: string,
): Promise<ConversationListRow[]> {
  const lastMessage = db
    .select({
      conversationId: chatMessages.conversationId,
      content: chatMessages.content,
      createdAt: chatMessages.createdAt,
      rn: sql<number>`row_number() over (partition by ${chatMessages.conversationId} order by ${chatMessages.createdAt} desc)`.as(
        "rn",
      ),
    })
    .from(chatMessages)
    .as("last_msg");

  const counts = db
    .select({
      conversationId: chatMessages.conversationId,
      total: count().as("total"),
    })
    .from(chatMessages)
    .groupBy(chatMessages.conversationId)
    .as("msg_counts");

  const rows = await db
    .select({
      conversation: chatConversations,
      preview: lastMessage.content,
      total: counts.total,
      issueKey: issues.key,
    })
    .from(chatConversations)
    .innerJoin(issues, eq(chatConversations.issueId, issues.id))
    .leftJoin(
      lastMessage,
      and(
        eq(lastMessage.conversationId, chatConversations.id),
        eq(lastMessage.rn, 1),
      ),
    )
    .leftJoin(counts, eq(counts.conversationId, chatConversations.id))
    .where(
      and(
        eq(issues.projectId, projectId),
        eq(issues.kind, "conversation"),
        eq(chatConversations.userId, userId),
      ),
    )
    .orderBy(desc(chatConversations.updatedAt));

  return rows.map((r) => ({
    ...r.conversation,
    lastMessagePreview: r.preview,
    messageCount: Number(r.total ?? 0),
    issueKey: r.issueKey,
  }));
}

export type ConversationWithIssueKey = ChatConversation & {
  issueKey: string | null;
};

// Used by the agent runner to mirror finish comments into the chat
// conversation (if any) that owns this issue. Doesn't filter by user
// because the agent run isn't running on behalf of a single requester
// — the kind='conversation' issue's chat row is unique by construction.
export async function findConversationByIssueId(
  issueId: string,
): Promise<ChatConversation | null> {
  const [row] = await db
    .select()
    .from(chatConversations)
    .where(eq(chatConversations.issueId, issueId))
    .limit(1);
  return row ?? null;
}

export async function findConversationByIdForUser(
  id: string,
  userId: string,
): Promise<ConversationWithIssueKey | null> {
  const [row] = await db
    .select({
      conversation: chatConversations,
      issueKey: issues.key,
    })
    .from(chatConversations)
    .leftJoin(issues, eq(chatConversations.issueId, issues.id))
    .where(
      and(eq(chatConversations.id, id), eq(chatConversations.userId, userId)),
    )
    .limit(1);
  if (!row) return null;
  return { ...row.conversation, issueKey: row.issueKey };
}

export async function listMessagesForConversation(
  conversationId: string,
): Promise<ChatMessage[]> {
  return db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId))
    .orderBy(asc(chatMessages.createdAt));
}

export async function insertConversation(
  data: NewChatConversation,
): Promise<ChatConversation> {
  const [row] = await db.insert(chatConversations).values(data).returning();
  if (!row) throw new Error("Failed to insert chat conversation");
  return row;
}

export async function updateConversation(
  id: string,
  userId: string,
  patch: Partial<NewChatConversation>,
): Promise<ChatConversation | null> {
  const [row] = await db
    .update(chatConversations)
    .set({ ...patch, updatedAt: new Date() })
    .where(
      and(eq(chatConversations.id, id), eq(chatConversations.userId, userId)),
    )
    .returning();
  return row ?? null;
}

export async function touchConversation(
  id: string,
): Promise<ChatConversation | null> {
  const [row] = await db
    .update(chatConversations)
    .set({ updatedAt: new Date() })
    .where(eq(chatConversations.id, id))
    .returning();
  return row ?? null;
}

export async function deleteConversation(
  id: string,
  userId: string,
): Promise<boolean> {
  const rows = await db
    .delete(chatConversations)
    .where(
      and(eq(chatConversations.id, id), eq(chatConversations.userId, userId)),
    )
    .returning({ id: chatConversations.id });
  return rows.length > 0;
}

export async function insertMessage(
  data: NewChatMessage,
): Promise<ChatMessage> {
  const [row] = await db.insert(chatMessages).values(data).returning();
  if (!row) throw new Error("Failed to insert chat message");
  return row;
}

export async function countMessagesForConversation(
  conversationId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(chatMessages)
    .where(eq(chatMessages.conversationId, conversationId));
  return row?.value ?? 0;
}
