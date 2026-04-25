"use client";

import { Square, Terminal as TerminalIcon, Trash2, X } from "lucide-react";

import { TerminalView } from "@/components/features/terminal/terminal-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { statusBadgeVariant } from "./status";

type Props = {
  session: SessionDTO;
  busy: boolean;
  onStop: (id: string) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
  onClose?: () => void;
};

export function SessionTerminalPane({
  session,
  busy,
  onStop,
  onDelete,
  onClose,
}: Props) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex h-10 shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-background px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <TerminalIcon className="size-4 text-muted-foreground" />
          <span className="truncate font-mono text-xs">
            {session.branchName ?? session.id.slice(0, 8)}
          </span>
          <Badge variant={statusBadgeVariant(session.status)}>
            {session.status}
          </Badge>
        </div>
        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy || session.status !== "running"}
            onClick={() => void onStop(session.id)}
          >
            <Square className="size-3.5" /> Stop
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void onDelete(session.id)}
          >
            <Trash2 className="size-3.5" /> Delete
          </Button>
          {onClose ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={onClose}
              title="Close terminal"
            >
              <X className="size-4" />
              <span className="sr-only">Close terminal</span>
            </Button>
          ) : null}
        </div>
      </div>
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className="absolute inset-0">
          <TerminalView sessionId={session.id} />
        </div>
      </div>
    </div>
  );
}
