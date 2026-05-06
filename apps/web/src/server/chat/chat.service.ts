import "server-only";

import { ApiError } from "@/lib/api";
import { parseMentions } from "@/lib/comments/mentions";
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
  CreateProjectConversationInput,
  SendChatMessageResultDTO,
  UpdateChatConversationInput,
} from "@/lib/validations/chat-schema";
import { findAgentById } from "@/server/agents/agent.repository";
import { dispatchAgentMentions } from "@/server/comments";
import {
  deleteIssue as deleteIssueRow,
  insertIssue,
  updateIssue as updateIssueRow,
} from "@/server/issues/issue.repository";
import { allocateNextIssueNumber } from "@/server/projects/project.repository";

import {
  countMessagesForConversation,
  deleteConversation as deleteConversationRow,
  findConversationByIdForUser,
  insertConversation,
  insertMessage,
  listConversationsForProject,
  listConversationsForUser,
  listMessagesForConversation,
  touchConversation,
  updateConversation as updateConversationRow,
  type ConversationListRow,
} from "./chat.repository";

const MAX_TITLE_LENGTH = 60;
const MAX_PREVIEW_LENGTH = 120;
const DEFAULT_TITLE = "New conversation";

const PROCESSING_ACK = "Got it — processing your message…";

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
    issueKey?: string | null;
  }),
): ChatConversationDTO {
  return {
    id: row.id,
    agentId: row.agentId,
    agentName: row.agentName,
    issueId: row.issueId ?? null,
    issueKey: row.issueKey ?? null,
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

export async function listProjectConversations(
  projectId: string,
  userId: string,
): Promise<ChatConversationDTO[]> {
  const rows = await listConversationsForProject(projectId, userId);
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
    issueKey: null,
  });
}

// Creates a project-scoped conversation: a kind='conversation' issue
// (so the project's issue stream knows about it) plus a chat row
// pointing at that issue. Title is shared between both rows; the
// chat row is the source of truth that the chat UI reads.
export async function createProjectConversation(
  projectId: string,
  userId: string,
  input: CreateProjectConversationInput,
): Promise<ChatConversationDTO> {
  const agent = await findAgentById(input.agentId);
  if (!agent) throw ApiError.unprocessable("Agent not found");

  const allocation = await allocateNextIssueNumber(projectId);
  if (!allocation) throw ApiError.notFound("Project not found");
  const issueKey = `${allocation.key}-${allocation.nextNumber}`;

  const title = input.title?.trim() || DEFAULT_TITLE;

  const issue = await insertIssue({
    projectId,
    key: issueKey,
    title,
    description: null,
    kind: "conversation",
  });

  const row = await insertConversation({
    userId,
    agentId: agent.id,
    agentName: agent.name,
    issueId: issue.id,
    title,
  });

  return toConversationDTO({
    ...row,
    lastMessagePreview: null,
    messageCount: 0,
    issueKey,
  });
}

export async function renameConversation(
  id: string,
  userId: string,
  input: UpdateChatConversationInput,
): Promise<ChatConversationDTO> {
  const existing = await findConversationByIdForUser(id, userId);
  if (!existing) throw ApiError.notFound("Conversation not found");
  const row = await updateConversationRow(id, userId, { title: input.title });
  if (!row) throw ApiError.notFound("Conversation not found");
  // Keep the linked issue's title in sync so the issues list reads the
  // same label as the chat sidebar.
  if (row.issueId) {
    await updateIssueRow(row.issueId, { title: input.title }).catch(
      () => undefined,
    );
  }
  const total = await countMessagesForConversation(row.id);
  return toConversationDTO({
    ...row,
    lastMessagePreview: null,
    messageCount: total,
    issueKey: existing.issueKey,
  });
}

export async function deleteConversation(
  id: string,
  userId: string,
): Promise<void> {
  const conv = await findConversationByIdForUser(id, userId);
  if (!conv) throw ApiError.notFound("Conversation not found");
  // For project-scoped conversations the issue row is the canonical
  // owner — deleting it cascades the chat row away. Free-form chats
  // delete the chat row directly.
  if (conv.issueId) {
    await deleteIssueRow(conv.issueId);
    return;
  }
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

  // Project-scoped conversations forward @mentions to the matching agents
  // (start a session or send a message into the existing one) and persist
  // the dispatch acks/notices as assistant chat messages so the user sees
  // them inline. Free-form chats fall through to the simulated reply.
  const issueId = conversation.issueId;
  const { handles } = parseMentions(input.content);
  const dispatched = issueId !== null && handles.length > 0;

  let assistantMessage: ChatMessage;

  if (dispatched) {
    const noticePieces: string[] = [];
    let ackCount = 0;
    await dispatchAgentMentions(issueId, input.content, {
      postNotice: async (body) => {
        noticePieces.push(body);
      },
      postAck: async () => {
        ackCount += 1;
      },
    });

    const ackLine =
      ackCount > 0
        ? ackCount === 1
          ? PROCESSING_ACK
          : `${PROCESSING_ACK} (${ackCount} agents)`
        : null;
    const body = [ackLine, ...noticePieces].filter(Boolean).join("\n\n").trim();

    assistantMessage = await insertMessage({
      conversationId: conversation.id,
      role: "assistant",
      content: body || PROCESSING_ACK,
    });
  } else {
    // Stubbed assistant reply for free-form chats. Swap this for real
    // model invocation when the chat backend is wired up.
    assistantMessage = await insertMessage({
      conversationId: conversation.id,
      role: "assistant",
      content: simulateAssistantReply(conversation.agentName, input.content),
    });
  }

  const updatedConversation = isFirstUserMessage
    ? await updateConversationRow(conversation.id, userId, {
        title: deriveTitle(input.content),
      })
    : await touchConversation(conversation.id);

  // First-message rename mirrors over to the linked issue so the
  // sidebar and the issues list agree.
  if (isFirstUserMessage && updatedConversation?.issueId) {
    await updateIssueRow(updatedConversation.issueId, {
      title: updatedConversation.title,
    }).catch(() => undefined);
  }

  const finalConversation = updatedConversation ?? conversation;
  const total = previousCount + 2;

  return {
    conversation: toConversationDTO({
      ...finalConversation,
      lastMessagePreview: assistantMessage.content,
      messageCount: total,
      issueKey: conversation.issueKey,
    }),
    userMessage: toMessageDTO(userMessage),
    assistantMessage: toMessageDTO(assistantMessage),
  };
}
