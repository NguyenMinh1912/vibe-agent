// Next.js runs this hook once before the server begins handling
// requests. We use it to reconcile any agent runs that were still
// flagged as 'running' when the previous process died — re-attaching to
// live tmux sessions or finalising them as appropriate. CI-CD runs are
// in-process only (no separate host runtime), so they can't be
// re-attached: the orchestrator is gone with the old process. The
// CI-CD pass just marks orphaned rows as failed so the UI doesn't
// show them stuck at "running" forever.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const [
    { reconcileRunningSessions },
    { reconcileStuckCiCdRuns, startPendingRunWatchdog },
  ] = await Promise.all([
    import("@/server/sessions/agent"),
    import("@/server/ci-cd"),
  ]);

  await reconcileRunningSessions().catch((err) => {
    console.error("[startup] session reconciliation failed", err);
  });
  await reconcileStuckCiCdRuns().catch((err) => {
    console.error("[startup] ci-cd reconciliation failed", err);
  });
  // Continuous safety net for VIBE-150: a paired host can accept
  // `cicd.startRun` and then fail to deliver `run_started` (outbox
  // relay down, host died, ingest rejecting). Without this the run row
  // would sit at "pending" forever; the watchdog flips it to "failed"
  // once the TTL elapses so the user gets a clear signal.
  startPendingRunWatchdog();
}
