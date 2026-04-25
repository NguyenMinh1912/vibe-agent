"use client";

import { Square, Trash2 } from "lucide-react";

import { TerminalView } from "@/components/features/terminal/terminal-view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { statusBadgeVariant } from "./status";

type Props = {
  session: SessionDTO | null;
  onOpenChange: (open: boolean) => void;
  onStop: (id: string) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
  busy?: boolean;
};

export function SessionDialog({
  session,
  onOpenChange,
  onStop,
  onDelete,
  busy,
}: Props) {
  const open = Boolean(session);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[80vh] w-[min(96vw,72rem)] max-w-none flex-col gap-0 p-0">
        <div className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <DialogTitle className="truncate text-sm font-medium">
              {session?.branchName ?? "Session"}
            </DialogTitle>
            {session ? (
              <Badge variant={statusBadgeVariant(session.status)}>
                {session.status}
              </Badge>
            ) : null}
          </div>
          {session ? (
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
            </div>
          ) : null}
        </div>
        <div className="min-h-0 flex-1">
          {session ? <TerminalView sessionId={session.id} /> : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
