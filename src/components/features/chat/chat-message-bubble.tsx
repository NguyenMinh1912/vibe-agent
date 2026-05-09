"use client";

import { Bot, User } from "lucide-react";

import type { ChatMessageDTO } from "@/lib/validations/chat-schema";
import { cn } from "@/lib/utils";

type Props = {
  message: ChatMessageDTO;
  agentName: string;
};

export function ChatMessageBubble({ message, agentName }: Props) {
  const isUser = message.role === "user";
  return (
    <div
      className={cn(
        "flex w-full gap-2 sm:gap-3",
        isUser ? "flex-row-reverse" : "flex-row",
      )}
    >
      <div
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full border border-border/60",
          isUser
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-muted-foreground",
        )}
        aria-hidden
      >
        {isUser ? <User className="size-3.5" /> : <Bot className="size-3.5" />}
      </div>
      <div
        className={cn(
          "flex max-w-[88%] flex-col gap-1 sm:max-w-[85%]",
          isUser ? "items-end" : "items-start",
        )}
      >
        <span className="text-[11px] font-medium text-muted-foreground">
          {isUser ? "You" : agentName}
        </span>
        <div
          className={cn(
            "whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-sm",
            isUser
              ? "rounded-br-sm bg-primary text-primary-foreground"
              : "rounded-bl-sm border border-border/60 bg-muted/40",
          )}
        >
          {message.content}
        </div>
      </div>
    </div>
  );
}

export function ChatTypingIndicator({ agentName }: { agentName: string }) {
  return (
    <div className="flex w-full gap-2 sm:gap-3">
      <div className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border/60 bg-muted text-muted-foreground">
        <Bot className="size-3.5" />
      </div>
      <div className="flex flex-col gap-1 items-start">
        <span className="text-[11px] font-medium text-muted-foreground">
          {agentName}
        </span>
        <div className="rounded-2xl rounded-bl-sm border border-border/60 bg-muted/40 px-3.5 py-2.5 shadow-sm">
          <div className="flex items-center gap-1">
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.3s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60 [animation-delay:-0.15s]" />
            <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/60" />
          </div>
        </div>
      </div>
    </div>
  );
}
