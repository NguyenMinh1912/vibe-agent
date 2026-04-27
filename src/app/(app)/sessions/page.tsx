import { AllSessionsTable } from "@/components/features/sessions/all-sessions-table";
import { listAllSessions } from "@/server/sessions";

export default async function SessionsPage() {
  const sessions = await listAllSessions();

  return (
    <div className="space-y-6 p-6">
      <header className="flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">Sessions</h1>
          <p className="text-sm text-muted-foreground">
            {sessions.length === 0
              ? "No sessions yet."
              : `${sessions.length} session${sessions.length === 1 ? "" : "s"} across all issues`}
          </p>
        </div>
      </header>

      <AllSessionsTable initialSessions={sessions} />
    </div>
  );
}
