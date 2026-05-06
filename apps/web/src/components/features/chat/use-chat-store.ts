"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  ApiClientError,
  createChatConversationRequest,
  deleteChatConversationRequest,
  getChatConversationRequest,
  listChatConversationsRequest,
  sendChatMessageRequest,
} from "@/lib/api-client";
import type {
  ChatConversationDetailDTO,
  ChatConversationDTO,
  ChatMessageDTO,
} from "@/lib/validations/chat-schema";
import { subscribe } from "@/lib/ws/client";

// Lets the project chat tab swap in a project-scoped create call (which
// also spins up the kind='conversation' issue) without forking the
// store. Default behaviour is unchanged for the global /chat page.
export type ChatStoreOptions = {
  createConversation?: (agentId: string) => Promise<ChatConversationDTO>;
  listConversations?: () => Promise<ChatConversationDTO[]>;
};

type State = {
  conversations: ChatConversationDTO[];
  activeId: string | null;
  detail: ChatConversationDetailDTO | null;
  loadingDetail: boolean;
  sending: boolean;
  error: string | null;
};

function applyConversationUpdate(
  list: ChatConversationDTO[],
  next: ChatConversationDTO,
): ChatConversationDTO[] {
  const idx = list.findIndex((c) => c.id === next.id);
  if (idx === -1) return [next, ...list];
  const updated = list.slice();
  updated[idx] = next;
  return sortByUpdatedDesc(updated);
}

function sortByUpdatedDesc(items: ChatConversationDTO[]): ChatConversationDTO[] {
  return [...items].sort((a, b) =>
    a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
  );
}

function messageOf(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError) return err.message;
  if (err instanceof Error) return err.message;
  return fallback;
}

type ChatStreamEvent = { type: "message.created"; message: ChatMessageDTO };

function bumpConversationForMessage(
  list: ChatConversationDTO[],
  message: ChatMessageDTO,
): ChatConversationDTO[] {
  const idx = list.findIndex((c) => c.id === message.conversationId);
  if (idx === -1) return list;
  const current = list[idx];
  const updated: ChatConversationDTO = {
    ...current,
    lastMessagePreview: message.content,
    messageCount: current.messageCount + 1,
    updatedAt: message.createdAt,
  };
  const next = list.slice();
  next[idx] = updated;
  return sortByUpdatedDesc(next);
}

export function useChatStore(
  initial: ChatConversationDTO[],
  options?: ChatStoreOptions,
) {
  const [state, setState] = useState<State>({
    conversations: sortByUpdatedDesc(initial),
    activeId: null,
    detail: null,
    loadingDetail: false,
    sending: false,
    error: null,
  });

  const detailAbortRef = useRef<AbortController | null>(null);
  // Stash the option callbacks in a ref so they don't have to be
  // memoised at the call site to keep refetch/create stable.
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const refetchList = useCallback(async () => {
    try {
      const list = optionsRef.current?.listConversations ?? listChatConversationsRequest;
      const items = await list();
      setState((s) => ({ ...s, conversations: sortByUpdatedDesc(items) }));
    } catch (err) {
      setState((s) => ({
        ...s,
        error: messageOf(err, "Failed to load conversations"),
      }));
    }
  }, []);

  const select = useCallback(async (id: string | null) => {
    detailAbortRef.current?.abort();
    if (!id) {
      setState((s) => ({ ...s, activeId: null, detail: null }));
      return;
    }
    setState((s) => ({
      ...s,
      activeId: id,
      detail: null,
      loadingDetail: true,
      error: null,
    }));
    const ctl = new AbortController();
    detailAbortRef.current = ctl;
    try {
      const detail = await getChatConversationRequest(id);
      if (ctl.signal.aborted) return;
      setState((s) =>
        s.activeId === id
          ? { ...s, detail, loadingDetail: false }
          : s,
      );
    } catch (err) {
      if (ctl.signal.aborted) return;
      setState((s) => ({
        ...s,
        loadingDetail: false,
        error: messageOf(err, "Failed to load conversation"),
      }));
    }
  }, []);

  useEffect(() => () => detailAbortRef.current?.abort(), []);

  // Stream server-pushed messages for the active conversation so agent
  // finish comments mirrored from a session show up without a refresh.
  // Tied to activeId — opening a different conversation tears down the
  // previous subscription.
  useEffect(() => {
    if (!state.activeId) return;
    const conversationId = state.activeId;
    return subscribe(
      "chat-conversation",
      { conversationId },
      (payload) => {
        const event = payload as ChatStreamEvent;
        if (event.type !== "message.created") return;
        setState((s) => {
          const conversations = bumpConversationForMessage(
            s.conversations,
            event.message,
          );
          if (s.detail?.id !== conversationId) {
            return { ...s, conversations };
          }
          if (s.detail.messages.some((m) => m.id === event.message.id)) {
            return { ...s, conversations };
          }
          return {
            ...s,
            conversations,
            detail: {
              ...s.detail,
              lastMessagePreview: event.message.content,
              messageCount: s.detail.messageCount + 1,
              updatedAt: event.message.createdAt,
              messages: [...s.detail.messages, event.message],
            },
          };
        });
      },
    );
  }, [state.activeId]);

  const create = useCallback(
    async (agentId: string) => {
      setState((s) => ({ ...s, error: null }));
      try {
        const factory =
          optionsRef.current?.createConversation ??
          ((id: string) => createChatConversationRequest({ agentId: id }));
        const conv = await factory(agentId);
        setState((s) => ({
          ...s,
          conversations: applyConversationUpdate(s.conversations, conv),
        }));
        await select(conv.id);
        return conv;
      } catch (err) {
        setState((s) => ({
          ...s,
          error: messageOf(err, "Failed to create conversation"),
        }));
        return null;
      }
    },
    [select],
  );

  const remove = useCallback(async (id: string) => {
    try {
      await deleteChatConversationRequest(id);
      setState((s) => ({
        ...s,
        conversations: s.conversations.filter((c) => c.id !== id),
        activeId: s.activeId === id ? null : s.activeId,
        detail: s.activeId === id ? null : s.detail,
      }));
    } catch (err) {
      setState((s) => ({
        ...s,
        error: messageOf(err, "Failed to delete conversation"),
      }));
    }
  }, []);

  const send = useCallback(async (content: string) => {
    let activeId: string | null = null;
    setState((s) => {
      activeId = s.activeId;
      return s.activeId ? { ...s, sending: true, error: null } : s;
    });
    if (!activeId) return;
    try {
      const result = await sendChatMessageRequest(activeId, { content });
      setState((s) => {
        if (s.activeId !== result.conversation.id) {
          return {
            ...s,
            sending: false,
            conversations: applyConversationUpdate(
              s.conversations,
              result.conversation,
            ),
          };
        }
        const baseDetail = s.detail ?? {
          ...result.conversation,
          messages: [],
        };
        return {
          ...s,
          sending: false,
          conversations: applyConversationUpdate(
            s.conversations,
            result.conversation,
          ),
          detail: {
            ...baseDetail,
            ...result.conversation,
            messages: [
              ...baseDetail.messages,
              result.userMessage,
              result.assistantMessage,
            ],
          },
        };
      });
    } catch (err) {
      setState((s) => ({
        ...s,
        sending: false,
        error: messageOf(err, "Failed to send message"),
      }));
    }
  }, []);

  const clearError = useCallback(() => {
    setState((s) => ({ ...s, error: null }));
  }, []);

  return {
    conversations: state.conversations,
    activeId: state.activeId,
    detail: state.detail,
    loadingDetail: state.loadingDetail,
    sending: state.sending,
    error: state.error,
    select,
    create,
    remove,
    send,
    refetchList,
    clearError,
  };
}
