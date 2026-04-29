// Next.js runs this hook once before the server begins handling
// requests. We use it to reconcile any agent runs that were still
// flagged as 'running' when the previous process died — re-attaching to
// live tmux sessions or finalising them as appropriate.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { reconcileRunningSessions } = await import(
    "@/server/sessions/agent"
  );

  await reconcileRunningSessions().catch((err) => {
    console.error("[startup] session reconciliation failed", err);
  });
}
