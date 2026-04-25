"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";

import { SessionTerminalPane } from "@/components/features/sessions/session-terminal-pane";
import { SessionsList } from "@/components/features/sessions/sessions-list";
import { useSessions } from "@/components/features/sessions/use-sessions";
import type { IssueDTO } from "@/lib/validations/issue-schema";

import {
  InlineDescription,
  InlinePriority,
  InlineStatus,
  InlineTitle,
  useInlineIssue,
} from "./inline-issue-fields";

const dateFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

type Props = {
  issue: IssueDTO;
};

export function IssueDetailView({ issue: initial }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const { issue, error, save } = useInlineIssue(initial);
  const {
    sessions,
    loading,
    error: sessionsError,
    busy,
    start,
    stop,
    remove,
  } = useSessions(issue.id);

  const selectedSessionId = searchParams.get("session");
  const selectedSession = selectedSessionId
    ? sessions.find((s) => s.id === selectedSessionId) ?? null
    : null;

  const setSelectedSession = useCallback(
    (id: string | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (id) params.set("session", id);
      else params.delete("session");
      const qs = params.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [pathname, router, searchParams],
  );

  async function handleStart() {
    const s = await start();
    if (s) setSelectedSession(s.id);
  }

  async function handleDelete(id: string) {
    await remove(id);
    if (selectedSessionId === id) setSelectedSession(null);
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(280px,360px)_1fr]">
      <div className="flex min-h-0 flex-col overflow-y-auto border-r border-border/60">
        <header className="space-y-3 border-b border-border/60 p-5">
          <InlineTitle
            value={issue.title}
            onSave={(title) => save({ title })}
            className="text-xl font-semibold tracking-tight"
          />
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <InlineStatus
              value={issue.status}
              onSave={(status) => save({ status })}
            />
            <InlinePriority
              value={issue.priority}
              onSave={(priority) => save({ priority })}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Updated {dateFormat.format(new Date(issue.updatedAt))}
          </p>
        </header>

        <section className="space-y-2 border-b border-border/60 p-5">
          <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            Description
          </h2>
          <InlineDescription
            value={issue.description}
            onSave={(description) => save({ description })}
            rows={6}
          />
        </section>

        <div className="p-5">
          <SessionsList
            sessions={sessions}
            loading={loading}
            busy={busy}
            error={sessionsError}
            selectedSessionId={selectedSessionId}
            onStart={handleStart}
            onSelect={setSelectedSession}
          />
        </div>

        {error ? (
          <p className="px-5 pb-5 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
      </div>

      <div className="min-h-0 min-w-0">
        <SessionTerminalPane
          session={selectedSession}
          busy={busy}
          onStop={stop}
          onDelete={handleDelete}
        />
      </div>
    </div>
  );
}
