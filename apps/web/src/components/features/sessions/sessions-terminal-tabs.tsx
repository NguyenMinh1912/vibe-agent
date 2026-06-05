"use client";

import { Bot } from "lucide-react";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import type { SessionDTO } from "@/lib/validations/session-schema";

import { AGENT_STATUS_META } from "./agent-status-meta";
import { SessionTerminalPane } from "./session-terminal-pane";
import {
  SessionsEmpty,
  SessionsHeader,
  sessionDisplayName,
} from "./sessions-list";

type Props = {
  sessions: SessionDTO[];
  loading: boolean;
  busy: boolean;
  error: string | null;
  /** Currently focused session; falls back to the first session. */
  selectedSessionId?: string | null;
  onSelect: (id: string) => void;
  onStart: () => void | Promise<unknown>;
  onStop: (id: string) => Promise<void> | void;
  onDelete: (id: string) => Promise<void> | void;
  onSessionUpdate?: (session: SessionDTO) => void;
  headerExtras?: React.ReactNode;
};

/**
 * Terminal view mode for an issue's sessions: a tab strip labeled by agent
 * name, with the active session's terminal pane rendered inline. Only the
 * active session's terminal is mounted (one WebSocket at a time); switching
 * tabs remounts the pane and replays recent logs.
 */
export function SessionsTerminalTabs({
  sessions,
  loading,
  busy,
  error,
  selectedSessionId,
  onSelect,
  onStart,
  onStop,
  onDelete,
  onSessionUpdate,
  headerExtras,
}: Props) {
  const active =
    sessions.find((s) => s.id === selectedSessionId) ?? sessions[0] ?? null;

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
      ) : sessions.length === 0 ? (
        <SessionsEmpty busy={busy} onStart={onStart} />
      ) : active ? (
        <Tabs
          value={active.id}
          onValueChange={onSelect}
          className="gap-2 rounded-md border border-border/60"
        >
          <TabsList className="h-auto flex-wrap justify-start gap-1 rounded-none border-b border-border/60 bg-transparent p-1">
            {sessions.map((s) => (
              <SessionTab key={s.id} session={s} />
            ))}
          </TabsList>
          <div className="h-[420px] min-h-0 overflow-hidden rounded-b-md bg-editor-terminal-background">
            <SessionTerminalPane
              key={active.id}
              session={active}
              busy={busy}
              onStop={onStop}
              onDelete={onDelete}
              onSessionUpdate={onSessionUpdate}
            />
          </div>
        </Tabs>
      ) : null}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

function SessionTab({ session }: { session: SessionDTO }) {
  const meta = AGENT_STATUS_META[session.agentRunStatus];
  const StatusIcon = meta.Icon;
  return (
    <TabsTrigger value={session.id} className="gap-1.5">
      {session.agentIcon ? (
        <span className="text-sm leading-none">{session.agentIcon}</span>
      ) : (
        <Bot className="size-3.5" />
      )}
      <span className="max-w-[10rem] truncate">
        {sessionDisplayName(session)}
      </span>
      <StatusIcon
        className={cn("size-3", meta.className, meta.spin && "animate-spin")}
        aria-label={meta.label}
      />
    </TabsTrigger>
  );
}
