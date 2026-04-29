"use client";

import { Bot, MessageSquarePlus, Sparkles } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { AgentDTO } from "@/lib/validations/agent-schema";

import { ChatConversationList } from "./chat-conversation-list";
import { ChatWindow } from "./chat-window";
import type { ChatMessage } from "./chat.types";
import { NewConversationDialog } from "./new-conversation-dialog";
import { useChatConversations } from "./use-chat-conversations";

type Props = {
  agents: AgentDTO[];
};

export function ChatLayout({ agents }: Props) {
  const {
    conversations,
    createConversation,
    deleteConversation,
    appendMessage,
  } = useChatConversations();

  const [activeId, setActiveId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const activeConversation = useMemo(() => {
    if (!activeId) return null;
    return conversations.find((c) => c.id === activeId) ?? null;
  }, [conversations, activeId]);

  const handleNew = useCallback(() => setDialogOpen(true), []);

  const handleAgentPick = useCallback(
    (agent: AgentDTO) => {
      const conv = createConversation({
        agentId: agent.id,
        agentName: agent.name,
      });
      setActiveId(conv.id);
    },
    [createConversation],
  );

  const handleDelete = useCallback(
    (id: string) => {
      deleteConversation(id);
      setActiveId((current) => (current === id ? null : current));
    },
    [deleteConversation],
  );

  const handleSendMessage = useCallback(
    async (text: string): Promise<ChatMessage> => {
      const conv = activeConversation;
      if (!conv) throw new Error("No active conversation");
      appendMessage(conv.id, { role: "user", content: text });
      await new Promise((resolve) =>
        setTimeout(resolve, 600 + Math.random() * 600),
      );
      const reply = appendMessage(conv.id, {
        role: "assistant",
        content: simulateAgentReply(conv.agentName, text),
      });
      return reply;
    },
    [activeConversation, appendMessage],
  );

  const noAgents = agents.length === 0;

  return (
    <div className="flex h-[calc(100vh-3rem)] min-h-0">
      <ChatConversationList
        conversations={conversations}
        activeId={activeId}
        onSelect={setActiveId}
        onNew={handleNew}
        onDelete={handleDelete}
      />

      {activeConversation ? (
        <ChatWindow
          key={activeConversation.id}
          conversation={activeConversation}
          onSendMessage={handleSendMessage}
        />
      ) : (
        <EmptyState
          noAgents={noAgents}
          hasConversations={conversations.length > 0}
          onNew={handleNew}
        />
      )}

      <NewConversationDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        agents={agents}
        onSelect={handleAgentPick}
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

function simulateAgentReply(agentName: string, userMessage: string): string {
  const greetings = [
    `Got it — let's dig in.`,
    `Thanks for the message!`,
    `Sure thing.`,
    `Happy to help.`,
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
    "Once the chat backend is connected, I'll respond using my configured model and prompt template. For now this thread is saved in your browser so you can keep iterating on the UX.",
  ].join("\n");
}
