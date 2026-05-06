import { z } from "zod";

export const ChatMessageRoleSchema = z.enum(["user", "assistant"]);
export type ChatMessageRole = z.infer<typeof ChatMessageRoleSchema>;

export const CreateChatConversationSchema = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
});
export type CreateChatConversationInput = z.infer<
  typeof CreateChatConversationSchema
>;

// Kicks off a project-scoped chat: creates a kind='conversation' issue
// (so it shows up alongside other project conversations) and a chat
// row pointing at that issue, in one atomic step.
export const CreateProjectConversationSchema = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
  title: z.string().trim().min(1).max(120).optional(),
});
export type CreateProjectConversationInput = z.infer<
  typeof CreateProjectConversationSchema
>;

export const UpdateChatConversationSchema = z.object({
  title: z.string().trim().min(1).max(120),
});
export type UpdateChatConversationInput = z.infer<
  typeof UpdateChatConversationSchema
>;

export const CreateChatMessageSchema = z.object({
  content: z.string().trim().min(1, { message: "Message cannot be empty" }).max(10_000),
});
export type CreateChatMessageInput = z.infer<typeof CreateChatMessageSchema>;

export type ChatMessageDTO = {
  id: string;
  conversationId: string;
  role: ChatMessageRole;
  content: string;
  createdAt: string;
};

export type ChatConversationDTO = {
  id: string;
  agentId: string | null;
  agentName: string;
  // Set when the conversation is anchored to a kind='conversation'
  // issue inside a project; null for free-form user-level chats.
  issueId: string | null;
  // Jira-style key (e.g. "VIBE-30") of the linked conversation issue.
  // Null for free-form chats with no project context.
  issueKey: string | null;
  title: string;
  lastMessagePreview: string | null;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
};

export type ChatConversationDetailDTO = ChatConversationDTO & {
  messages: ChatMessageDTO[];
};

export type SendChatMessageResultDTO = {
  conversation: ChatConversationDTO;
  userMessage: ChatMessageDTO;
  assistantMessage: ChatMessageDTO;
};
