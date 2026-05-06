"use client";

import { Bot, MessageSquarePlus, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";

import { Button } from "@/components/ui/button";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import type { ChatConversationDTO } from "@/lib/validations/chat-schema";

import { ChatConversationList } from "./chat-conversation-list";
import { ChatWindow } from "./chat-window";
import { NewConversationDialog } from "./new-conversation-dialog";
import { useChatStore, type ChatStoreOptions } from "./use-chat-store";

type Props = {
  agents: AgentDTO[];
  initialConversations: ChatConversationDTO[];
  // Optional hooks the project chat tab uses to swap in project-scoped
  // create/list calls without forking the layout.
  storeOptions?: ChatStoreOptions;
  // Wired by ProjectChatLayout to open the issue sessions drawer for
  // the conversation's linked issue. Omitted for the global /chat page.
  onOpenIssue?: (issueId: string) => void;
};

export function ChatLayout({
  agents,
  initialConversations,
  storeOptions,
  onOpenIssue,
}: Props) {
  const {
    conversations,
    activeId,
    detail,
    loadingDetail,
    sending,
    error,
    select,
    create,
    remove,
    send,
    clearError,
  } = useChatStore(initialConversations, storeOptions);

  const [dialogOpen, setDialogOpen] = useState(false);

  const handleNew = useCallback(() => setDialogOpen(true), []);

  const handleAgentPick = useCallback(
    async (agent: AgentDTO) => {
      await create(agent.id);
    },
    [create],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      await remove(id);
    },
    [remove],
  );

  const noAgents = agents.length === 0;

  return (
    <div className="flex h-[calc(100vh-3rem)] min-h-0 flex-col">
      {error ? (
        <div className="flex items-center justify-between gap-3 border-b border-destructive/30 bg-destructive/10 px-4 py-2 text-xs text-destructive">
          <span>{error}</span>
          <button
            type="button"
            onClick={clearError}
            aria-label="Dismiss error"
            className="rounded p-0.5 hover:bg-destructive/20"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <ChatConversationList
          conversations={conversations}
          activeId={activeId}
          onSelect={(id) => void select(id)}
          onNew={handleNew}
          onDelete={handleDelete}
        />

        {detail ? (
          <ChatWindow
            key={detail.id}
            conversation={detail}
            loading={loadingDetail}
            sending={sending}
            // Mention picker is only useful when the conversation is
            // anchored to a project issue — that's how we know which
            // agents the dispatch can target. Free-form chats stay simple.
            mentionAgents={detail.issueId ? agents : undefined}
            onSendMessage={(text) => void send(text)}
            onOpenIssue={onOpenIssue}
          />
        ) : activeId && loadingDetail ? (
          <section className="flex min-w-0 flex-1 items-center justify-center bg-background text-sm text-muted-foreground">
            Loading conversation…
          </section>
        ) : (
          <EmptyState
            noAgents={noAgents}
            hasConversations={conversations.length > 0}
            onNew={handleNew}
          />
        )}
      </div>

      <NewConversationDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        agents={agents}
        onSelect={(agent) => {
          void handleAgentPick(agent);
        }}
      />
    </div>
  );
}

function EmptyState({
  noAgents,
  hasConversations,
  onNew,
}: {
  noAgents: boolean;
  hasConversations: boolean;
  onNew: () => void;
}) {
  return (
    <section className="flex min-w-0 flex-1 items-center justify-center bg-gradient-to-b from-background to-muted/30 px-6 py-12">
      <div className="max-w-md text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Sparkles className="size-6" />
        </div>
        <h2 className="mt-4 text-lg font-semibold tracking-tight">
          Chat with your agents
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Have free-form conversations with any agent in your workspace. Pick an
          agent to start a thread, ask questions, brainstorm ideas, or refine a
          prompt.
        </p>

        {noAgents ? (
          <div className="mt-6 rounded-lg border border-dashed border-border/60 bg-background/60 p-4 text-left text-sm">
            <div className="flex items-start gap-2">
              <Bot className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <div>
                <p className="font-medium">Create an agent first</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  You need at least one agent before you can start a chat.
                </p>
                <Button
                  asChild
                  size="sm"
                  variant="outline"
                  className="mt-3"
                >
                  <Link href="/agents">Go to Agents</Link>
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-6 flex justify-center">
            <Button type="button" onClick={onNew}>
              <MessageSquarePlus />
              {hasConversations
                ? "Start another conversation"
                : "Start your first conversation"}
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}
