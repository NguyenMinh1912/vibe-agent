import { z } from "zod";

export const ChatMessageRoleSchema = z.enum(["user", "assistant"]);
export type ChatMessageRole = z.infer<typeof ChatMessageRoleSchema>;

export const CreateChatConversationSchema = z.object({
  agentId: z.string().uuid({ message: "agentId must be a UUID" }),
});
export type CreateChatConversationInput = z.infer<
  typeof CreateChatConversationSchema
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
