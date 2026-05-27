"use client";

import { Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { AgentPanel } from "@/components/features/sessions/agent-panel";
import { TerminalView } from "@/components/features/terminal/terminal-view";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ApiClientError, getSessionRequest } from "@/lib/api-client";
import type { SessionDTO } from "@/lib/validations/session-schema";

type Props = {
  sessionId: string | null;
  onClose: () => void;
};

export function CommentAgentDrawer({ sessionId, onClose }: Props) {
  const [session, setSession] = useState<SessionDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trackedSessionId, setTrackedSessionId] = useState<string | null>(
    sessionId,
  );

  if (trackedSessionId !== sessionId) {
    setTrackedSessionId(sessionId);
    setSession(null);
    setError(null);
  }

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    void (async () => {
      try {
        const fresh = await getSessionRequest(sessionId);
        if (!cancelled) setSession(fresh);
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
  }, [sessionId]);

  return (
    <Sheet
      open={Boolean(sessionId)}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="flex w-full max-w-none flex-col p-0 sm:max-w-[680px] lg:max-w-[820px]"
        aria-describedby={undefined}
      >
        <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-3">
          <SheetTitle className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Agent session
          </SheetTitle>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            title="Close"
          >
            <X className="size-4" />
            <span className="sr-only">Close</span>
          </Button>
        </div>
        <div className="min-h-0 flex-1">
          {session ? (
            session.agentRuntime === "cli" ? (
              // CLI agents drive their work in the PTY, so the interactive
              // terminal is the right surface here — not the headless panel.
              <div className="h-full min-h-0">
                <TerminalView sessionId={session.id} />
              </div>
            ) : (
              <AgentPanel session={session} onSessionUpdate={setSession} />
            )
          ) : error ? (
            <p
              role="alert"
              className="px-4 py-5 text-sm text-destructive"
            >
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
