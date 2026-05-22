// Next.js runs this hook once before the server begins handling
// requests. Agent-session reconciliation is owned by the host:
// when a paired host dials back, it triggers a host-scoped
// `reconcileRunningSessions` (see apps/web/src/server/host-agent/server.ts).
// The web app must NOT mark sessions as failed on its own startup,
// because a remote host may still be running them — and even for
// web-owned sessions we'd rather wait for the runtime to declare them
// dead than guess from this side. CI-CD runs are in-process only,
// so they still need this pass to clear orphaned rows.
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { reconcileStuckCiCdRuns, startPendingRunWatchdog } = await import(
    "@/server/ci-cd"
  );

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
