"use client";

import { SessionsList } from "./sessions-list";
import { useSessions } from "./use-sessions";

type Props = {
  issueId: string;
  selectedSessionId?: string | null;
  onOpenSession: (id: string) => void;
};

export function SessionsSection({
  issueId,
  selectedSessionId,
  onOpenSession,
}: Props) {
  const { sessions, loading, error, busy, start } = useSessions(issueId);

  async function handleStart() {
    const s = await start();
    if (s) onOpenSession(s.id);
  }

  return (
    <SessionsList
      sessions={sessions}
      loading={loading}
      busy={busy}
      error={error}
      selectedSessionId={selectedSessionId}
      onStart={handleStart}
      onSelect={onOpenSession}
    />
  );
}
