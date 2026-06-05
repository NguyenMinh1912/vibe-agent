"use client";

import { useEffect, useState } from "react";

import type { IssueDTO } from "@/lib/validations/issue-schema";

import { SessionPaneDrawer } from "./session-pane-drawer";
import { SessionsList } from "./sessions-list";
import { SessionsTerminalTabs } from "./sessions-terminal-tabs";
import { SessionsViewToggle } from "./sessions-view-toggle";
import { StartBuildingDialog } from "./start-building-dialog";
import { useSessionsViewMode } from "./use-sessions-view-mode";
import type { SessionsController } from "./use-sessions";

type Props = {
  issue: Pick<IssueDTO, "id" | "key" | "title" | "description">;
  // Session state is owned by the parent so siblings (e.g. the comments
  // section's live CLI terminal) can read the same list without a second
  // fetch / WebSocket subscription.
  controller: SessionsController;
  selectedSessionId?: string | null;
  onSelectSession?: (id: string | null) => void;
};

export function SessionsSection({
  issue,
  controller,
  selectedSessionId: controlledSelectedId,
  onSelectSession,
}: Props) {
  const {
    sessions,
    loading,
    error,
    busy,
    refetch,
    start,
    stop,
    remove,
    replaceSession,
  } = controller;
  const { mode, setMode } = useSessionsViewMode();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    null,
  );
  const [expectingSession, setExpectingSession] = useState(false);

  const isControlled = onSelectSession !== undefined;
  const selectedSessionId = isControlled
    ? controlledSelectedId ?? null
    : internalSelectedId;

  function selectSession(id: string | null) {
    if (isControlled) onSelectSession?.(id);
    else setInternalSelectedId(id);
  }

  // PreviewButton creates a session via its own API call outside this hook;
  // refresh when it signals a change so the new session appears in the list.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ issueId: string }>).detail;
      if (detail?.issueId === issue.id) void refetch();
    };
    window.addEventListener("vibe:sessions-changed", handler);
    return () => window.removeEventListener("vibe:sessions-changed", handler);
  }, [issue.id, refetch]);

  // Show skeleton while waiting for a session spawned by an @mention comment.
  useEffect(() => {
    let clearTimer: ReturnType<typeof setTimeout> | undefined;
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ issueId: string }>).detail;
      if (detail?.issueId === issue.id) {
        clearTimeout(clearTimer);
        setExpectingSession(true);
        // Auto-clear after 30s in case the session never arrives.
        clearTimer = setTimeout(() => setExpectingSession(false), 30_000);
      }
    };
    window.addEventListener("vibe:session-loading", handler);
    return () => {
      window.removeEventListener("vibe:session-loading", handler);
      clearTimeout(clearTimer);
    };
  }, [issue.id]);

  // Clear the skeleton once real sessions arrive.
  useEffect(() => {
    if (sessions.length > 0) setExpectingSession(false);
  }, [sessions.length]);

  const selectedSession = selectedSessionId
    ? sessions.find((s) => s.id === selectedSessionId) ?? null
    : null;

  const viewToggle = <SessionsViewToggle value={mode} onChange={setMode} />;

  return (
    <>
      {mode === "terminal" ? (
        <SessionsTerminalTabs
          sessions={sessions}
          loading={loading}
          busy={busy}
          error={error}
          selectedSessionId={selectedSessionId}
          onSelect={selectSession}
          onStart={() => setPickerOpen(true)}
          onStop={stop}
          onDelete={remove}
          onSessionUpdate={replaceSession}
          headerExtras={viewToggle}
        />
      ) : (
        <SessionsList
          sessions={sessions}
          loading={loading}
          busy={busy}
          error={error}
          selectedSessionId={selectedSessionId}
          expectingSession={expectingSession}
          onStart={() => setPickerOpen(true)}
          onSelect={selectSession}
          headerExtras={viewToggle}
        />
      )}
      <StartBuildingDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        issue={issue}
        start={start}
        busy={busy}
        onCreated={(s) => selectSession(s.id)}
      />
      {/* List mode opens the session in a side drawer; terminal mode renders
          the terminal inline, so the drawer would double up. */}
      {mode === "list" ? (
        <SessionPaneDrawer
          sessionId={selectedSessionId}
          session={selectedSession}
          busy={busy}
          onStop={stop}
          onDelete={remove}
          onClose={() => selectSession(null)}
          onSessionUpdate={replaceSession}
        />
      ) : null}
    </>
  );
}
