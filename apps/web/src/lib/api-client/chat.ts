import type {
  ChatConversationDetailDTO,
  ChatConversationDTO,
  CreateChatConversationInput,
  CreateChatMessageInput,
  CreateProjectConversationInput,
  SendChatMessageResultDTO,
  UpdateChatConversationInput,
} from "@/lib/validations/chat-schema";

import { apiFetch } from "./fetch";

export function listChatConversationsRequest(): Promise<
  ChatConversationDTO[]
> {
  return apiFetch<ChatConversationDTO[]>("/api/v1/chat/conversations", {
    method: "GET",
  });
}

export function getChatConversationRequest(
  id: string,
): Promise<ChatConversationDetailDTO> {
  return apiFetch<ChatConversationDetailDTO>(
    `/api/v1/chat/conversations/${id}`,
    { method: "GET" },
  );
}

export function createChatConversationRequest(
  input: CreateChatConversationInput,
): Promise<ChatConversationDTO> {
  return apiFetch<ChatConversationDTO>("/api/v1/chat/conversations", {
    method: "POST",
    json: input,
  });
}

export function updateChatConversationRequest(
  id: string,
  patch: UpdateChatConversationInput,
): Promise<ChatConversationDTO> {
  return apiFetch<ChatConversationDTO>(`/api/v1/chat/conversations/${id}`, {
    method: "PATCH",
    json: patch,
  });
}

export function deleteChatConversationRequest(id: string): Promise<void> {
  return apiFetch<void>(`/api/v1/chat/conversations/${id}`, {
    method: "DELETE",
  });
}

export function sendChatMessageRequest(
  id: string,
  input: CreateChatMessageInput,
): Promise<SendChatMessageResultDTO> {
  return apiFetch<SendChatMessageResultDTO>(
    `/api/v1/chat/conversations/${id}/messages`,
    {
      method: "POST",
      json: input,
    },
  );
}

export function listProjectConversationsRequest(
  projectId: string,
): Promise<ChatConversationDTO[]> {
  return apiFetch<ChatConversationDTO[]>(
    `/api/v1/projects/${projectId}/conversations`,
    { method: "GET" },
  );
}

export function createProjectConversationRequest(
  projectId: string,
  input: CreateProjectConversationInput,
): Promise<ChatConversationDTO> {
  return apiFetch<ChatConversationDTO>(
    `/api/v1/projects/${projectId}/conversations`,
    { method: "POST", json: input },
  );
}
