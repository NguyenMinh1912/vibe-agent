"use client";

import { useEffect, useState } from "react";

import type { IssueDTO } from "@/lib/validations/issue-schema";

import { SessionPaneDrawer } from "./session-pane-drawer";
import { SessionsList } from "./sessions-list";
import { StartBuildingDialog } from "./start-building-dialog";
import { useSessions } from "./use-sessions";

type Props = {
  issue: Pick<IssueDTO, "id" | "key" | "title" | "description">;
  selectedSessionId?: string | null;
  onSelectSession?: (id: string | null) => void;
};

export function SessionsSection({
  issue,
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
  } = useSessions(issue.id);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [internalSelectedId, setInternalSelectedId] = useState<string | null>(
    null,
  );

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

  const selectedSession = selectedSessionId
    ? sessions.find((s) => s.id === selectedSessionId) ?? null
    : null;

  return (
    <>
      <SessionsList
        sessions={sessions}
        loading={loading}
        busy={busy}
        error={error}
        selectedSessionId={selectedSessionId}
        onStart={() => setPickerOpen(true)}
        onSelect={selectSession}
      />
      <StartBuildingDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        issue={issue}
        start={start}
        busy={busy}
        onCreated={(s) => selectSession(s.id)}
      />
      <SessionPaneDrawer
        sessionId={selectedSessionId}
        session={selectedSession}
        busy={busy}
        onStop={stop}
        onDelete={remove}
        onClose={() => selectSession(null)}
        onSessionUpdate={replaceSession}
      />
    </>
  );
}
