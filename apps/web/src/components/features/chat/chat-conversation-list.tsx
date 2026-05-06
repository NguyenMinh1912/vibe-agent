"use client";

import { Bot, MessageSquarePlus, MoreHorizontal, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatDate } from "@/lib/date-format";
import type { ChatConversationDTO } from "@/lib/validations/chat-schema";
import { cn } from "@/lib/utils";

type Props = {
  conversations: ChatConversationDTO[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
};

export function ChatConversationList({
  conversations,
  activeId,
  onSelect,
  onNew,
  onDelete,
}: Props) {
  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-border/60 bg-muted/20">
      <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3 py-2.5">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">Conversations</h2>
          <p className="text-[11px] text-muted-foreground">
            {conversations.length} total
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          onClick={onNew}
          aria-label="Start new conversation"
        >
          <MessageSquarePlus />
          New
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5">
        {conversations.length === 0 ? (
          <div className="m-3 rounded-md border border-dashed border-border/60 bg-background/40 p-4 text-center text-xs text-muted-foreground">
            No conversations yet. Click <span className="font-medium">New</span>{" "}
            to start chatting.
          </div>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {conversations.map((conv) => {
              const preview = conv.lastMessagePreview ?? "No messages yet";
              const isActive = conv.id === activeId;
              return (
                <li key={conv.id}>
                  <div
                    className={cn(
                      "group relative flex cursor-pointer flex-col gap-0.5 rounded-md px-2.5 py-2 text-left transition-colors",
                      isActive
                        ? "bg-accent text-foreground"
                        : "hover:bg-accent/50",
                    )}
                    onClick={() => onSelect(conv.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(conv.id);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                  >
                    <div className="flex items-center gap-1.5">
                      {conv.issueKey ? (
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                          {conv.issueKey}
                        </span>
                      ) : null}
                      <p className="line-clamp-1 flex-1 text-sm font-medium">
                        {conv.title}
                      </p>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label={`Actions for ${conv.title}`}
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "flex size-6 items-center justify-center rounded text-muted-foreground transition-colors",
                            "hover:bg-background hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                          )}
                        >
                          <MoreHorizontal className="size-3.5" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="end"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <DropdownMenuItem
                            onSelect={() => onDelete(conv.id)}
                            className="text-destructive focus:text-destructive [&_svg]:text-destructive"
                          >
                            <Trash2 className="size-3.5" />
                            <span>Delete</span>
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                    <p className="line-clamp-1 text-[11px] text-muted-foreground">
                      {preview}
                    </p>
                    <div className="flex items-center gap-1.5 pt-0.5 text-[10px] text-muted-foreground">
                      <Bot className="size-3" />
                      <span className="truncate">{conv.agentName}</span>
                      <span className="ml-auto">
                        {formatDate(conv.updatedAt)}
                      </span>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
