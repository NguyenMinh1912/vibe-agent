import "server-only";

import { ApiError } from "@/lib/api";
import type {
  ChatConversation,
  ChatMessage,
} from "@/lib/db/schema/chat-conversations";
import type {
  ChatConversationDetailDTO,
  ChatConversationDTO,
  ChatMessageDTO,
  ChatMessageRole,
  CreateChatConversationInput,
  CreateChatMessageInput,
  SendChatMessageResultDTO,
  UpdateChatConversationInput,
} from "@/lib/validations/chat-schema";
import { findAgentById } from "@/server/agents/agent.repository";

import {
  countMessagesForConversation,
  deleteConversation as deleteConversationRow,
  findConversationByIdForUser,
  insertConversation,
  insertMessage,
  listConversationsForUser,
  listMessagesForConversation,
  touchConversation,
  updateConversation as updateConversationRow,
  type ConversationListRow,
} from "./chat.repository";

const MAX_TITLE_LENGTH = 60;
const MAX_PREVIEW_LENGTH = 120;
const DEFAULT_TITLE = "New conversation";

function deriveTitle(content: string): string {
  const single = content.replace(/\s+/g, " ").trim();
  if (!single) return DEFAULT_TITLE;
  if (single.length <= MAX_TITLE_LENGTH) return single;
  return `${single.slice(0, MAX_TITLE_LENGTH)}…`;
}

function trimPreview(content: string | null): string | null {
  if (!content) return null;
  const single = content.replace(/\s+/g, " ").trim();
  if (!single) return null;
  if (single.length <= MAX_PREVIEW_LENGTH) return single;
  return `${single.slice(0, MAX_PREVIEW_LENGTH)}…`;
}

function toMessageDTO(row: ChatMessage): ChatMessageDTO {
  return {
    id: row.id,
    conversationId: row.conversationId,
    role: row.role as ChatMessageRole,
    content: row.content,
    createdAt: row.createdAt.toISOString(),
  };
}

function toConversationDTO(
  row: ConversationListRow | (ChatConversation & {
    lastMessagePreview?: string | null;
    messageCount?: number;
  }),
): ChatConversationDTO {
  return {
    id: row.id,
    agentId: row.agentId,
    agentName: row.agentName,
    title: row.title,
    lastMessagePreview: trimPreview(row.lastMessagePreview ?? null),
    messageCount: row.messageCount ?? 0,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function simulateAssistantReply(
  agentName: string,
  userMessage: string,
): string {
  const greetings = [
    "Got it — let's dig in.",
    "Thanks for the message!",
    "Sure thing.",
    "Happy to help.",
  ];
  const greeting = greetings[Math.floor(Math.random() * greetings.length)];
  const echo =
    userMessage.length > 200
      ? `${userMessage.slice(0, 200).trim()}…`
      : userMessage.trim();

  return [
    `${greeting} I'm ${agentName}, and this is a simulated reply.`,
    "",
    `You said: "${echo}"`,
    "",
    "Once the chat backend is wired to the model, I'll respond using my configured prompt template. For now your conversations are saved in the database so you can keep iterating.",
  ].join("\n");
}

export async function listConversations(
  userId: string,
): Promise<ChatConversationDTO[]> {
  const rows = await listConversationsForUser(userId);
  return rows.map(toConversationDTO);
}

export async function getConversation(
  id: string,
  userId: string,
): Promise<ChatConversationDetailDTO> {
  const row = await findConversationByIdForUser(id, userId);
  if (!row) throw ApiError.notFound("Conversation not found");
  const messages = await listMessagesForConversation(row.id);
  return {
    ...toConversationDTO({
      ...row,
      lastMessagePreview: messages.at(-1)?.content ?? null,
      messageCount: messages.length,
    }),
    messages: messages.map(toMessageDTO),
  };
}

export async function createConversation(
  userId: string,
  input: CreateChatConversationInput,
): Promise<ChatConversationDTO> {
  const agent = await findAgentById(input.agentId);
  if (!agent) throw ApiError.unprocessable("Agent not found");

  const row = await insertConversation({
    userId,
    agentId: agent.id,
    agentName: agent.name,
    title: DEFAULT_TITLE,
  });

  return toConversationDTO({
    ...row,
    lastMessagePreview: null,
    messageCount: 0,
  });
}

export async function renameConversation(
  id: string,
  userId: string,
  input: UpdateChatConversationInput,
): Promise<ChatConversationDTO> {
  const row = await updateConversationRow(id, userId, { title: input.title });
  if (!row) throw ApiError.notFound("Conversation not found");
  const total = await countMessagesForConversation(row.id);
  return toConversationDTO({
    ...row,
    lastMessagePreview: null,
    messageCount: total,
  });
}

export async function deleteConversation(
  id: string,
  userId: string,
): Promise<void> {
  const ok = await deleteConversationRow(id, userId);
  if (!ok) throw ApiError.notFound("Conversation not found");
}

export async function sendMessage(
  id: string,
  userId: string,
  input: CreateChatMessageInput,
): Promise<SendChatMessageResultDTO> {
  const conversation = await findConversationByIdForUser(id, userId);
  if (!conversation) throw ApiError.notFound("Conversation not found");

  const previousCount = await countMessagesForConversation(conversation.id);
  const isFirstUserMessage = previousCount === 0;

  const userMessage = await insertMessage({
    conversationId: conversation.id,
    role: "user",
    content: input.content,
  });

  // Stubbed assistant reply. Swap this for real model invocation when
  // the chat backend is wired up; the rest of the persistence flow
  // (touching updatedAt, returning the pair, etc.) stays the same.
  const assistantMessage = await insertMessage({
    conversationId: conversation.id,
    role: "assistant",
    content: simulateAssistantReply(conversation.agentName, input.content),
  });

  const updatedConversation = isFirstUserMessage
    ? await updateConversationRow(conversation.id, userId, {
        title: deriveTitle(input.content),
      })
    : await touchConversation(conversation.id);

  const finalConversation = updatedConversation ?? conversation;
  const total = previousCount + 2;

  return {
    conversation: toConversationDTO({
      ...finalConversation,
      lastMessagePreview: assistantMessage.content,
      messageCount: total,
    }),
    userMessage: toMessageDTO(userMessage),
    assistantMessage: toMessageDTO(assistantMessage),
  };
}
