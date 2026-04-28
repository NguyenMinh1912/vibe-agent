"use client";

import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ApiClientError, getSessionRequest } from "@/lib/api-client";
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
  // The list-driven `session` is preferred (live updates), but fall back to a
  // direct fetch when the id is in the URL but not yet in the cached list —
  // e.g. after a hard refresh or when arriving via a deep link.
  const [fetched, setFetched] = useState<SessionDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trackedId, setTrackedId] = useState<string | null>(sessionId);

  if (trackedId !== sessionId) {
    setTrackedId(sessionId);
    setFetched(null);
    setError(null);
  }

  useEffect(() => {
    if (!sessionId || session) return;
    let cancelled = false;
    void (async () => {
      try {
        const fresh = await getSessionRequest(sessionId);
        if (!cancelled) setFetched(fresh);
      } catch (e) {
        if (cancelled) return;
        setError(
          e instanceof ApiClientError || e instanceof Error
            ? e.message
            : "Failed to load session",
        );
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId, session]);

  const resolved = session ?? fetched;

  return (
    <Sheet
      open={Boolean(sessionId)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="flex w-full max-w-none flex-col p-0 sm:max-w-[760px] lg:max-w-[1040px] xl:max-w-[1200px]"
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
          ) : error ? (
            <p role="alert" className="px-4 py-5 text-sm text-destructive">
              {error}
            </p>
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
