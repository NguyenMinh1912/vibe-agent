import "server-only";

import { and, eq, isNull, lt } from "drizzle-orm";

import { db } from "@/lib/db";
import { cicdRuns, cicdStepRuns } from "@/lib/db/schema/ci-cd";

import { cancelCiCdStep } from "./host";
import { createCicdLogger } from "./log";
import {
  listNonTerminalRuns,
  listStepRunsByRun,
  updateRun,
  updateStepRun,
} from "./repository";

const log = createCicdLogger("ci-cd-reconciler");

/**
 * Finalises CI-CD runs that were still flagged `pending` / `running`
 * when the previous process died. The orchestrator runs in-process and
 * holds the run lifecycle in memory; a server restart kills the
 * orchestrator without giving it a chance to write a terminal status,
 * leaving the row stuck. Without this pass the user sees runs that
 * never leave "running" — there's no way to recover except editing
 * the DB by hand.
 *
 * For each stuck run we:
 *   - kill any tmux sessions the run still has registered, in case
 *     they outlived the process,
 *   - mark every non-terminal step row as `failed` so the per-step UI
 *     reflects the abort,
 *   - flip the run row to `failed` with `finishedAt = now`.
 *
 * Safe to run at startup before the request handlers go live: nothing
 * else is creating new runs at that moment, so we won't race a freshly
 * triggered "pending" row.
 */
export async function reconcileStuckCiCdRuns(): Promise<void> {
  const stuck = await listNonTerminalRuns();
  if (stuck.length === 0) return;

  log.info("startup reconcile", { stuckRuns: stuck.length });
  for (const run of stuck) {
    try {
      const steps = await listStepRunsByRun(run.id);
      for (const step of steps) {
        if (step.status === "running" || step.status === "pending") {
          if (step.tmuxSessionName) {
            await cancelCiCdStep({
              tmuxSessionName: step.tmuxSessionName,
            }).catch(() => undefined);
          }
          await updateStepRun(step.id, {
            status: "failed",
            finishedAt: step.finishedAt ?? new Date(),
          });
        }
      }
      await updateRun(run.id, {
        status: "failed",
        finishedAt: run.finishedAt ?? new Date(),
      });
      log.info("finalised stuck run", { runId: run.id });
    } catch (err) {
      log.error("failed to finalise stuck run", err, { runId: run.id });
    }
  }
}

/**
 * Default time-to-live for a `pending` run that has never received a
 * `run_started` event. 60s comfortably covers a slow `git fetch` /
 * `git worktree add` on a cold repo without leaving the UI staring at
 * an indefinite "pending" badge when the host-side pipeline is broken.
 */
const DEFAULT_PENDING_TTL_MS = 60_000;

let watchdogTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Periodic watchdog that fails any run sitting in `pending` past
 * {@link DEFAULT_PENDING_TTL_MS} without ever receiving a
 * `run_started` event from the host (i.e. `started_at IS NULL`).
 *
 * Why this exists (VIBE-150): when the host receives `cicd.startRun`
 * but its lifecycle events never make it back to web — outbox relay
 * not running, host died between `accepted: true` and the first emit,
 * ingest rejecting on a hostId mismatch — the run row sits at
 * `pending` indefinitely. The UI just renders "Waiting for step to
 * start…" forever and the user has no signal that something broke.
 *
 * Scope is deliberately narrow:
 *  - `status = 'pending'` (no `run_started` ingested),
 *  - `started_at IS NULL` (defence in depth — `applyRunStarted` is the
 *    only path that sets it, but pin both predicates anyway so a future
 *    refactor can't silently widen the sweep),
 *  - `created_at` older than the TTL.
 *
 * `running` rows are left alone — they have an active host working on
 * them and the existing startup reconciler already handles the
 * crash-mid-run case.
 */
export async function sweepStuckPendingRuns(
  ttlMs: number = DEFAULT_PENDING_TTL_MS,
): Promise<void> {
  const cutoff = new Date(Date.now() - ttlMs);
  const stuck = await db
    .select({ id: cicdRuns.id })
    .from(cicdRuns)
    .where(
      and(
        eq(cicdRuns.status, "pending"),
        isNull(cicdRuns.startedAt),
        lt(cicdRuns.createdAt, cutoff),
      ),
    );
  if (stuck.length === 0) return;

  const now = new Date();
  for (const { id } of stuck) {
    try {
      await updateRun(id, { status: "failed", finishedAt: now });
      await db
        .update(cicdStepRuns)
        .set({ status: "cancelled", finishedAt: now })
        .where(
          and(
            eq(cicdStepRuns.runId, id),
            eq(cicdStepRuns.status, "pending"),
          ),
        );
      log.warn("failed pending run past TTL (no run_started)", {
        runId: id,
        ttlMs,
      });
    } catch (err) {
      log.error("watchdog failed to sweep run", err, { runId: id });
    }
  }
}

/**
 * Start the periodic watchdog. Safe to call once at server boot —
 * subsequent calls are no-ops so HMR doesn't stack timers. Returns a
 * `stop` handle for tests/teardown.
 */
export function startPendingRunWatchdog(opts?: {
  intervalMs?: number;
  ttlMs?: number;
}): { stop: () => void } {
  if (watchdogTimer) {
    return { stop: stopPendingRunWatchdog };
  }
  const interval = opts?.intervalMs ?? 15_000;
  const ttl = opts?.ttlMs ?? DEFAULT_PENDING_TTL_MS;
  watchdogTimer = setInterval(() => {
    void sweepStuckPendingRuns(ttl).catch((err) => {
      log.error("watchdog sweep failed", err);
    });
  }, interval);
  // Don't keep the process alive just for the watchdog tick.
  watchdogTimer.unref?.();
  return { stop: stopPendingRunWatchdog };
}

export function stopPendingRunWatchdog(): void {
  if (watchdogTimer) {
    clearInterval(watchdogTimer);
    watchdogTimer = null;
  }
}
