"use client";

import { Loader2, Plus, Sparkles, Terminal } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { SessionDialog } from "./session-dialog";
import { statusBadgeVariant } from "./status";
import { useSessions } from "./use-sessions";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Props = {
  issueId: string;
};

export function SessionsSection({ issueId }: Props) {
  const { sessions, loading, error, busy, start, stop, remove } =
    useSessions(issueId);
  const [openId, setOpenId] = useState<string | null>(null);

  const openSession = openId
    ? sessions.find((s) => s.id === openId) ?? null
    : null;

  async function handleStart() {
    const s = await start();
    if (s) setOpenId(s.id);
  }

  async function handleStop(id: string) {
    await stop(id);
  }

  async function handleDelete(id: string) {
    await remove(id);
    if (openId === id) setOpenId(null);
  }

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
            onClick={handleStart}
          >
            <Plus className="size-3.5" /> New
          </Button>
        ) : null}
      </div>

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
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
            onClick={handleStart}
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
            <SessionRow key={s.id} session={s} onOpen={() => setOpenId(s.id)} />
          ))}
        </ul>
      )}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <SessionDialog
        session={openSession}
        onOpenChange={(o) => {
          if (!o) setOpenId(null);
        }}
        onStop={handleStop}
        onDelete={handleDelete}
        busy={busy}
      />
    </section>
  );
}

function SessionRow({
  session,
  onOpen,
}: {
  session: SessionDTO;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Terminal className="size-4 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate font-mono text-xs">
          {session.branchName ?? session.id.slice(0, 8)}
        </span>
        <Badge variant={statusBadgeVariant(session.status)}>
          {session.status}
        </Badge>
        <span className="text-xs text-muted-foreground">
          {dateFormat.format(new Date(session.createdAt))}
        </span>
      </button>
    </li>
  );
}
