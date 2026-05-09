"use client";

import { Loader2, Play, Plus, Sparkles, Terminal } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/date-format";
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
};

export function SessionsList({
  sessions,
  loading,
  busy,
  error,
  selectedSessionId,
  expectingSession,
  onStart,
  onSelect,
}: Props) {
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <p className="text-xs uppercase tracking-wide text-muted-foreground">
          Sessions
        </p>
        {sessions.length > 0 ? (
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

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : sessions.length === 0 && expectingSession ? (
        <ul className="divide-y divide-border/60 rounded-md border border-border/60">
          <SessionRowSkeleton />
        </ul>
      ) : sessions.length === 0 ? (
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
      <div className="min-w-0 flex-1 space-y-1">
        <div className="h-3 w-28 rounded bg-muted" />
        <div className="h-2.5 w-44 rounded bg-muted" />
      </div>
      <div className="h-5 w-16 rounded-full bg-muted" />
      <div className="h-3 w-20 rounded bg-muted" />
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
        <Icon className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 space-y-0.5">
          <span
            className={cn(
              "block truncate text-xs",
              isPreview ? "font-medium" : "font-mono",
            )}
          >
            {isPreview
              ? "Preview"
              : (session.branchName ?? session.id.slice(0, 8))}
          </span>
          {session.worktreePath ? (
            <span
              className="block truncate font-mono text-[10px] text-muted-foreground"
              title={session.worktreePath}
            >
              {session.worktreePath}
            </span>
          ) : null}
        </div>
        <Badge variant={statusBadgeVariant(session.status)}>
          {session.status}
        </Badge>
        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline">
          {formatDateTime(session.createdAt)}
        </span>
      </button>
    </li>
  );
}
