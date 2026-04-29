"use client";

import { Bot, Sparkles } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { AgentDTO } from "@/lib/validations/agent-schema";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  agents: AgentDTO[];
  onSelect: (agent: AgentDTO) => void;
};

export function NewConversationDialog({
  open,
  onOpenChange,
  agents,
  onSelect,
}: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            Start a new conversation
          </DialogTitle>
          <DialogDescription>
            Pick an agent to chat with. Each agent has its own model and
            personality.
          </DialogDescription>
        </DialogHeader>

        {agents.length === 0 ? (
          <div className="rounded-md border border-dashed border-border/60 bg-muted/30 p-6 text-center text-sm text-muted-foreground">
            <p className="font-medium text-foreground">No agents yet</p>
            <p className="mt-1">
              Create one in{" "}
              <a
                href="/agents"
                className="font-medium text-foreground underline-offset-2 hover:underline"
              >
                Agents
              </a>{" "}
              first to start chatting.
            </p>
          </div>
        ) : (
          <div className="grid max-h-[60vh] gap-2 overflow-y-auto pr-1">
            {agents.map((agent) => (
              <button
                key={agent.id}
                type="button"
                onClick={() => {
                  onSelect(agent);
                  onOpenChange(false);
                }}
                className={cn(
                  "group flex items-start gap-3 rounded-lg border border-border/60 bg-background p-3 text-left transition-colors",
                  "hover:border-ring hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground group-hover:bg-background">
                  <Bot className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className="truncate text-sm font-medium">
                      {agent.name}
                    </p>
                    <span className="rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                      {agent.model}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                    {agent.promptTemplate}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
