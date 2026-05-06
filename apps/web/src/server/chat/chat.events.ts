import "server-only";

import { createEventBus } from "@/server/events/event-bus";
import type { ChatMessageDTO } from "@/lib/validations/chat-schema";

export type ChatConversationEvent =
  | { type: "message.created"; message: ChatMessageDTO };

const bus = createEventBus<ChatConversationEvent>("__vibeChatListeners");

export function subscribeChatConversation(
  conversationId: string,
  listener: (event: ChatConversationEvent) => void,
): () => void {
  return bus.subscribe(conversationId, listener);
}

export function publishChatConversationEvent(
  conversationId: string,
  event: ChatConversationEvent,
): void {
  bus.publish(conversationId, event);
}
