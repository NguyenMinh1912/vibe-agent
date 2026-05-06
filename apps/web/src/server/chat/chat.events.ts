import "server-only";

import type { ChatMessageDTO } from "@/lib/validations/chat-schema";

export type ChatConversationEvent =
  | { type: "message.created"; message: ChatMessageDTO };

type Listener = (event: ChatConversationEvent) => void;

// Pinned to globalThis so the custom server (tsx) and Next.js module
// contexts share one map — publishers (API route / agent runner) and
// subscribers (WS server) otherwise talk to different instances.
const g = globalThis as typeof globalThis & {
  __vibeChatListeners?: Map<string, Set<Listener>>;
};
if (!g.__vibeChatListeners) g.__vibeChatListeners = new Map();
const listeners = g.__vibeChatListeners;

export function subscribeChatConversation(
  conversationId: string,
  listener: Listener,
): () => void {
  let set = listeners.get(conversationId);
  if (!set) {
    set = new Set();
    listeners.set(conversationId, set);
  }
  set.add(listener);
  return () => {
    const s = listeners.get(conversationId);
    if (!s) return;
    s.delete(listener);
    if (s.size === 0) listeners.delete(conversationId);
  };
}

export function publishChatConversationEvent(
  conversationId: string,
  event: ChatConversationEvent,
): void {
  const set = listeners.get(conversationId);
  if (!set) return;
  for (const fn of set) {
    try {
      fn(event);
    } catch {
      // swallow listener errors
    }
  }
}
