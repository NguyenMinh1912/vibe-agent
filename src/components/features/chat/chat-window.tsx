"use client";

import { ArrowLeft, Bot, Info } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import type { ChatConversationDetailDTO } from "@/lib/validations/chat-schema";

import { ChatInput, type ChatInputHandle } from "./chat-input";
import {
  ChatMessageBubble,
  ChatTypingIndicator,
} from "./chat-message-bubble";

type Props = {
  conversation: ChatConversationDetailDTO;
  loading: boolean;
  sending: boolean;
  onSendMessage: (text: string) => Promise<void> | void;
  onBack?: () => void;
};

export function ChatWindow({
  conversation,
  loading,
  sending,
  onSendMessage,
  onBack,
}: Props) {
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<ChatInputHandle | null>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversation.messages.length, sending]);

  useEffect(() => {
    inputRef.current?.focus();
  }, [conversation.id]);

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-background">
      <header className="flex items-center gap-2 border-b border-border/60 px-3 py-2.5 sm:gap-3 sm:px-5 sm:py-3">
        {onBack ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onBack}
            aria-label="Back to conversations"
            className="md:hidden"
          >
            <ArrowLeft />
          </Button>
        ) : null}
        <div className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Bot className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold tracking-tight">
            {conversation.title}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            Chatting with {conversation.agentName}
          </p>
        </div>
      </header>

      <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-4 sm:gap-5">
          {loading ? (
            <div className="flex items-center justify-center py-12 text-sm text-muted-foreground">
              Loading conversation…
            </div>
          ) : conversation.messages.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border/60 bg-muted/20 p-6 text-center">
              <Bot className="mx-auto mb-2 size-6 text-muted-foreground" />
              <p className="text-sm font-medium">
                Say hi to {conversation.agentName}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Type a message below to start the conversation.
              </p>
            </div>
          ) : (
            conversation.messages.map((m) => (
              <ChatMessageBubble
                key={m.id}
                message={m}
                agentName={conversation.agentName}
              />
            ))
          )}
          {sending ? (
            <ChatTypingIndicator agentName={conversation.agentName} />
          ) : null}
          {conversation.messages.length > 0 && !sending && !loading ? (
            <div className="flex items-center justify-center gap-1.5 pt-2 text-[11px] text-muted-foreground">
              <Info className="size-3" />
              Replies are simulated until backend chat is wired up.
            </div>
          ) : null}
          <div ref={messagesEndRef} />
        </div>
      </div>

      <ChatInput
        ref={inputRef}
        disabled={sending || loading}
        placeholder={`Message ${conversation.agentName}…`}
        onSend={(text) => {
          void onSendMessage(text);
        }}
      />
    </section>
  );
}
