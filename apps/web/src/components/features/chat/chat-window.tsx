"use client";

import { Bot, Info, Terminal } from "lucide-react";
import { useEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { AgentDTO } from "@/lib/validations/agent-schema";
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
  // When provided, the input opens an @mention picker so the user can
  // address other agents in the project. Omitted for free-form chats.
  mentionAgents?: AgentDTO[];
  onSendMessage: (text: string) => Promise<void> | void;
  // Project chats route this to open the IssueDrawer for the
  // conversation's linked issue. Free-form chats leave it unset.
  onOpenIssue?: (issueId: string) => void;
};

export function ChatWindow({
  conversation,
  loading,
  sending,
  mentionAgents,
  onSendMessage,
  onOpenIssue,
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
      <header className="flex items-center gap-3 border-b border-border/60 px-5 py-3">
        <div className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Bot className="size-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {conversation.issueKey ? (
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                {conversation.issueKey}
              </span>
            ) : null}
            <h2 className="truncate text-sm font-semibold tracking-tight">
              {conversation.title}
            </h2>
          </div>
          <p className="truncate text-xs text-muted-foreground">
            Chatting with {conversation.agentName}
          </p>
        </div>
        {conversation.issueId && onOpenIssue ? (
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onOpenIssue(conversation.issueId!)}
                  aria-label="Open issue sessions"
                >
                  <Terminal />
                  Sessions
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">
                View sessions for the linked issue
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        ) : null}
      </header>

      <div className="flex-1 overflow-y-auto px-5 py-6">
        <div className="mx-auto flex max-w-3xl flex-col gap-5">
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
          {conversation.messages.length > 0 &&
          !sending &&
          !loading &&
          !conversation.issueId ? (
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
        placeholder={
          mentionAgents
            ? `Message ${conversation.agentName} or @mention another agent…`
            : `Message ${conversation.agentName}…`
        }
        agents={mentionAgents}
        onSend={(text) => {
          void onSendMessage(text);
        }}
      />
    </section>
  );
}
