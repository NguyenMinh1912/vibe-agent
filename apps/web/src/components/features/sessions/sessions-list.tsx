"use client";

import { Bot, Loader2, Play, Plus, Sparkles, Terminal } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { statusBadgeVariant } from "./status";

type Props = {
  sessions: SessionDTO[];
  loading: boolean;
  busy: boolean;
  error: string | null;
  selectedSessionId?: string | null;
  expectingSession?: boolean;
  onStart: () => void | Promise<unknown>;
  onSelect: (id: string) => void;
  /** Extra controls rendered in the header next to the "New" button. */
  headerExtras?: React.ReactNode;
};

/** Display label for a session: the backing agent's name, or a sensible
 * fallback for preview / agent-less sessions. Shared so the list row, the
 * terminal tabs, and the pane all label sessions identically. */
export function sessionDisplayName(session: SessionDTO): string {
  if (session.kind === "preview") return "Preview";
  return session.agentName ?? "Agent";
}

export function SessionsHeader({
  hasSessions,
  busy,
  onStart,
  extras,
}: {
  hasSessions: boolean;
  busy: boolean;
  onStart: () => void | Promise<unknown>;
  extras?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs uppercase tracking-wide text-muted-foreground">
        Sessions
      </p>
      <div className="flex items-center gap-1">
        {extras}
        {hasSessions ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => void onStart()}
          >
            <Plus className="size-3.5" /> New
          </Button>
        ) : null}
      </div>
    </div>
  );
}

export function SessionsEmpty({
  busy,
  onStart,
}: {
  busy: boolean;
  onStart: () => void | Promise<unknown>;
}) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-border/60 p-4">
      <p className="text-sm text-muted-foreground">
        No sessions yet. Start a Claude Code session to begin building this
        issue.
      </p>
      <Button
        type="button"
        size="sm"
        disabled={busy}
        onClick={() => void onStart()}
      >
        {busy ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <Sparkles className="size-3.5" />
        )}
        Start Building
      </Button>
    </div>
  );
}

export function SessionsList({
  sessions,
  loading,
  busy,
  error,
  selectedSessionId,
  expectingSession,
  onStart,
  onSelect,
  headerExtras,
}: Props) {
  return (
    <section className="space-y-2">
      <SessionsHeader
        hasSessions={sessions.length > 0}
        busy={busy}
        onStart={onStart}
        extras={headerExtras}
      />

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : sessions.length === 0 && expectingSession ? (
        <ul className="divide-y divide-border/60 rounded-md border border-border/60">
          <SessionRowSkeleton />
        </ul>
      ) : sessions.length === 0 ? (
        <SessionsEmpty busy={busy} onStart={onStart} />
      ) : (
        <ul className="divide-y divide-border/60 rounded-md border border-border/60">
          {sessions.map((s) => (
            <SessionRow
              key={s.id}
              session={s}
              active={s.id === selectedSessionId}
              onSelect={() => onSelect(s.id)}
            />
          ))}
        </ul>
      )}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function SessionRowSkeleton() {
  return (
    <li className="flex animate-pulse items-center gap-3 px-3 py-2">
      <div className="size-4 shrink-0 rounded bg-muted" />
      <div className="h-3 w-28 min-w-0 flex-1 rounded bg-muted" />
      <div className="h-5 w-16 rounded-full bg-muted" />
    </li>
  );
}

function SessionRow({
  session,
  active,
  onSelect,
}: {
  session: SessionDTO;
  active: boolean;
  onSelect: () => void;
}) {
  const isPreview = session.kind === "preview";
  const Icon = isPreview ? Play : Terminal;
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-current={active ? "true" : undefined}
        className={cn(
          "flex w-full items-center gap-2 px-2 py-2 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:gap-3 sm:px-3",
          active && "bg-muted/60",
        )}
      >
        {session.agentIcon ? (
          <span className="size-4 shrink-0 text-center text-base leading-none">
            {session.agentIcon}
          </span>
        ) : isPreview ? (
          <Icon className="size-4 shrink-0 text-muted-foreground" />
        ) : (
          <Bot className="size-4 shrink-0 text-muted-foreground" />
        )}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">
          {sessionDisplayName(session)}
        </span>
        <Badge variant={statusBadgeVariant(session.status)}>
          {session.status}
        </Badge>
      </button>
    </li>
  );
}
