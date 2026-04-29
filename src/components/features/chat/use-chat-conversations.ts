"use client";

import { useCallback, useSyncExternalStore } from "react";

import type { ChatConversation, ChatMessage } from "./chat.types";

const STORAGE_KEY = "vibe-agent.chat.conversations.v1";

let cache: ChatConversation[] | null = null;
const listeners = new Set<() => void>();
const SERVER_SNAPSHOT: ChatConversation[] = [];

function readStorage(): ChatConversation[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatConversation[];
    if (!Array.isArray(parsed)) return [];
    return sortByUpdatedDesc(parsed);
  } catch {
    return [];
  }
}

function writeStorage(conversations: ChatConversation[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
  } catch {
    // ignore — quota or privacy mode
  }
}

function getSnapshot(): ChatConversation[] {
  if (cache === null) cache = readStorage();
  return cache;
}

function getServerSnapshot(): ChatConversation[] {
  return SERVER_SNAPSHOT;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function update(
  updater: (prev: ChatConversation[]) => ChatConversation[],
): ChatConversation[] {
  const next = updater(getSnapshot());
  cache = next;
  writeStorage(next);
  listeners.forEach((l) => l());
  return next;
}

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function sortByUpdatedDesc(items: ChatConversation[]) {
  return [...items].sort((a, b) =>
    a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0,
  );
}

function deriveTitle(content: string) {
  const single = content.replace(/\s+/g, " ").trim();
  if (single.length <= 60) return single || "New conversation";
  return `${single.slice(0, 60)}…`;
}

export type UseChatConversations = ReturnType<typeof useChatConversations>;

export function useChatConversations() {
  const conversations = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const createConversation = useCallback(
    (input: { agentId: string; agentName: string }) => {
      const now = new Date().toISOString();
      const conv: ChatConversation = {
        id: newId(),
        agentId: input.agentId,
        agentName: input.agentName,
        title: "New conversation",
        messages: [],
        createdAt: now,
        updatedAt: now,
      };
      update((prev) => sortByUpdatedDesc([conv, ...prev]));
      return conv;
    },
    [],
  );

  const deleteConversation = useCallback((id: string) => {
    update((prev) => prev.filter((c) => c.id !== id));
  }, []);

  const renameConversation = useCallback((id: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    update((prev) =>
      sortByUpdatedDesc(
        prev.map((c) =>
          c.id === id
            ? { ...c, title: trimmed, updatedAt: new Date().toISOString() }
            : c,
        ),
      ),
    );
  }, []);

  const appendMessage = useCallback(
    (
      conversationId: string,
      message: Omit<ChatMessage, "id" | "createdAt"> &
        Partial<Pick<ChatMessage, "id" | "createdAt">>,
    ): ChatMessage => {
      const created: ChatMessage = {
        id: message.id ?? newId(),
        role: message.role,
        content: message.content,
        createdAt: message.createdAt ?? new Date().toISOString(),
      };
      update((prev) =>
        sortByUpdatedDesc(
          prev.map((c) => {
            if (c.id !== conversationId) return c;
            const isFirstUserMessage =
              c.messages.length === 0 && created.role === "user";
            return {
              ...c,
              title: isFirstUserMessage
                ? deriveTitle(created.content)
                : c.title,
              messages: [...c.messages, created],
              updatedAt: created.createdAt,
            };
          }),
        ),
      );
      return created;
    },
    [],
  );

  return {
    conversations,
    createConversation,
    deleteConversation,
    renameConversation,
    appendMessage,
  };
}
