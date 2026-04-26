"use client";

import { useState } from "react";

import type { IssueDTO } from "@/lib/validations/issue-schema";

import { SessionsList } from "./sessions-list";
import { StartBuildingDialog } from "./start-building-dialog";
import { useSessions } from "./use-sessions";

type Props = {
  issue: Pick<IssueDTO, "id" | "title" | "description">;
  selectedSessionId?: string | null;
  onOpenSession: (id: string) => void;
};

export function SessionsSection({
  issue,
  selectedSessionId,
  onOpenSession,
}: Props) {
  const { sessions, loading, error, busy, start } = useSessions(issue.id);
  const [pickerOpen, setPickerOpen] = useState(false);

  return (
    <>
      <SessionsList
        sessions={sessions}
        loading={loading}
        busy={busy}
        error={error}
        selectedSessionId={selectedSessionId}
        onStart={() => setPickerOpen(true)}
        onSelect={onOpenSession}
      />
      <StartBuildingDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        issue={issue}
        start={start}
        busy={busy}
        onCreated={(s) => onOpenSession(s.id)}
      />
    </>
  );
}
