"use client";

import { Loader2 } from "lucide-react";

import { useDrawerWidth } from "@/components/features/issues/use-drawer-width";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { SessionTerminalPane } from "./session-terminal-pane";

type Props = {
  sessionId: string | null;
  session: SessionDTO | null;
  busy: boolean;
  onStop: (id: string) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
  onClose: () => void;
  onSessionUpdate?: (session: SessionDTO) => void;
};

export function SessionPaneDrawer({
  sessionId,
  session,
  busy,
  onStop,
  onDelete,
  onClose,
  onSessionUpdate,
}: Props) {
  // `session` comes from the parent's cached sessions list, which is loaded
  // via listSessionsRequest and kept live by the issue-sessions WS stream.
  // On a deep-link refresh the list resolves within a tick, so we just show
  // a loader until it's there — no extra fetch needed.
  const resolved = session;

  // Match the issue drawer's persisted width so opening a session keeps the
  // same panel size the user dragged the issue drawer to (shared localStorage
  // key via useDrawerWidth).
  const { width } = useDrawerWidth();

  return (
    <Sheet
      open={Boolean(sessionId)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="flex flex-col p-0"
        style={{ maxWidth: `${width}px` }}
        aria-describedby={undefined}
      >
        <SheetTitle className="sr-only">Session</SheetTitle>
        <div className="min-h-0 flex-1">
          {resolved ? (
            <SessionTerminalPane
              session={resolved}
              busy={busy}
              onStop={onStop}
              onDelete={async (id) => {
                await onDelete(id);
                onClose();
              }}
              onClose={onClose}
              onSessionUpdate={onSessionUpdate}
            />
          ) : (
            <div className="flex h-full items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading session…
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
