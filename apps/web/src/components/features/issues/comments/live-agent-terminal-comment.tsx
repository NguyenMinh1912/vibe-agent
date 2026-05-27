"use client";

import { Bot, Loader2, Maximize2, Square } from "lucide-react";

import { TerminalView } from "@/components/features/terminal/terminal-view";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SessionDTO } from "@/lib/validations/session-schema";

type Props = {
  session: SessionDTO;
  // Grab keyboard focus on mount. Only the single-card case should pass
  // true so stacked terminals don't fight over the cursor.
  autoFocus: boolean;
  busy: boolean;
  onStop: (id: string) => void;
  onExpand: (id: string) => void;
};

export function LiveAgentTerminalComment({
  session,
  autoFocus,
  busy,
  onStop,
  onExpand,
}: Props) {
  const subtitle = session.branchName ?? session.id.slice(0, 8);
  const agentName = session.agentName ?? "Agent";

  return (
    <div className="flex gap-3">
      <Avatar className="size-7 shrink-0">
        <AvatarFallback className="bg-primary/10 text-primary">
          {session.agentIcon ? (
            <span className="text-base leading-none">{session.agentIcon}</span>
          ) : (
            <Bot className="size-4" />
          )}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="text-sm font-medium">{agentName}</span>
          <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
            Agent
          </Badge>
          <Badge variant="info" className="h-5 px-1.5 text-[10px]">
            <Loader2 className="animate-spin" />
            Running
          </Badge>
          <span className="truncate font-mono text-xs text-muted-foreground">
            {subtitle}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy || session.status !== "running"}
              onClick={() => onStop(session.id)}
              className="h-7 gap-1 px-2 text-xs text-muted-foreground"
              aria-label="Stop session"
            >
              <Square className="size-3.5" />
              Stop
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onExpand(session.id)}
              className="size-7 text-muted-foreground"
              aria-label="Expand terminal"
              title="Open full terminal"
            >
              <Maximize2 className="size-3.5" />
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Agent is working — type in the terminal to respond or approve tool
          requests.
        </p>
        <div className="h-[360px] overflow-hidden rounded-md border border-border/60 bg-editor-terminal-background">
          <TerminalView sessionId={session.id} autoFocus={autoFocus} />
        </div>
      </div>
    </div>
  );
}
