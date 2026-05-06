import {
  index,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { agents } from "./agents";
import { issues } from "./issues";
import { users } from "./users";

export const chatMessageRoleEnum = pgEnum("chat_message_role", [
  "user",
  "assistant",
]);

export const chatConversations = pgTable(
  "chat_conversations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // When the source agent is deleted we keep the conversation history
    // (the user can still read it); we only lose the link.
    agentId: uuid("agent_id").references(() => agents.id, {
      onDelete: "set null",
    }),
    // Optional link to a kind='conversation' issue. Set when the
    // conversation lives in a project's chat tab; null for free-form
    // user-level chats started from the global /chat page. Cascade
    // delete keeps the issue and the chat row in lockstep.
    issueId: uuid("issue_id").references(() => issues.id, {
      onDelete: "cascade",
    }),
    // Snapshot of the agent name at conversation creation so the list
    // still reads sensibly after the agent row is renamed or deleted.
    agentName: text("agent_name").notNull(),
    title: text("title").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => ({
    userIdx: index("chat_conversations_user_id_idx").on(t.userId),
    issueIdx: index("chat_conversations_issue_id_idx").on(t.issueId),
  }),
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => chatConversations.id, { onDelete: "cascade" }),
    role: chatMessageRoleEnum("role").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => ({
    conversationIdx: index("chat_messages_conversation_id_idx").on(
      t.conversationId,
    ),
  }),
);

export type ChatConversation = typeof chatConversations.$inferSelect;
export type NewChatConversation = typeof chatConversations.$inferInsert;
export type ChatMessage = typeof chatMessages.$inferSelect;
export type NewChatMessage = typeof chatMessages.$inferInsert;
