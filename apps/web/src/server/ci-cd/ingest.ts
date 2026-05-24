import "server-only";

import type {
  CicdEventEnvelope,
  CicdEventPayload,
} from "@vibe/host-protocol";
import { and, eq, inArray } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  cicdEventLog,
  cicdRuns,
  cicdStepRuns,
} from "@/lib/db/schema/ci-cd";

import { createCicdLogger } from "./log";

const log = createCicdLogger("ci-cd-ingest");

/**
 * Persist a batch of host-side CI/CD lifecycle events into Postgres
 * idempotently and apply the matching `cicd_runs` / `cicd_step_runs`
 * state transition.
 *
 * Idempotency: `cicd_event_log` is the dedupe ledger — inserts use
 * `ON CONFLICT (event_id) DO NOTHING`. If the row already exists we
 * still include the eventId in the response so the host's relay can
 * delete its outbox copy (a duplicate POST is a no-op from our side
 * but should not stall the queue).
 *
 * Authorisation: each envelope's `runId` must point at a `cicd_runs`
 * row whose `hostId` matches the bearer-authenticated host. Foreign
 * runIds are silently skipped without acking — the relay will keep
 * retrying, which is the safe choice if the row is briefly absent
 * (e.g. the trigger PG insert hasn't replicated yet); we don't expect
 * a real compromised-host scenario here because the host bearer key
 * was used to mint `cicd_runs.hostId` in the first place.
 */
export async function ingestCicdEvents(
  batch: CicdEventEnvelope[],
  authHostId: string,
): Promise<{ accepted: string[] }> {
  log.info("ingest batch", { size: batch.length, hostId: authHostId });
  const accepted: string[] = [];

  for (const envelope of batch) {
    try {
      const ackable = await applyOneEvent(envelope, authHostId);
      if (ackable) {
        accepted.push(envelope.eventId);
        log.info("applied event", {
          runId: envelope.runId,
          seq: envelope.seq,
          kind: envelope.payload.kind,
        });
      }
    } catch (err) {
      log.error("failed to apply event", err, {
        eventId: envelope.eventId,
        runId: envelope.runId,
        kind: envelope.payload.kind,
      });
      // Skip — relay will retry on next tick.
    }
  }

  return { accepted };
}

async function applyOneEvent(
  envelope: CicdEventEnvelope,
  authHostId: string,
): Promise<boolean> {
  return db.transaction(async (tx) => {
    // 1. Look up the target run. A missing run row almost certainly
    //    means the host has a runId web doesn't (e.g. the user
    //    deleted the run in PG while the host was offline). We ack
    //    so the outbox stops re-trying.
    const [run] = await tx
      .select({ id: cicdRuns.id, hostId: cicdRuns.hostId })
      .from(cicdRuns)
      .where(eq(cicdRuns.id, envelope.runId))
      .limit(1);
    if (!run) return true;

    // 2. Authorise. A run whose hostId matches the bearer host is the
    //    expected path. Mismatch → leave unacked so the right host
    //    can pick it up (this is a defensive guard; in practice
    //    cicd_runs.hostId was stamped by the same key on trigger).
    if (run.hostId !== authHostId) {
      log.warn("host mismatch, skipping (not acked, relay will retry)", {
        eventId: envelope.eventId,
        runId: envelope.runId,
        runHostId: run.hostId,
        authHostId,
      });
      return false;
    }

    // 3. Idempotent insert into the event log.
    const ins = await tx
      .insert(cicdEventLog)
      .values({
        eventId: envelope.eventId,
        runId: envelope.runId,
        hostId: authHostId,
        seq: envelope.seq,
        payload: envelope.payload,
      })
      .onConflictDoNothing()
      .returning({ eventId: cicdEventLog.eventId });

    // Already-seen event: ack and skip state apply (we may have
    // already applied it on the first attempt; re-applying would be
    // safe but redundant).
    if (ins.length === 0) return true;

    // 4. Apply the state transition.
    await applyTransition(tx, envelope);
    return true;
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function applyTransition(
  tx: Tx,
  envelope: CicdEventEnvelope,
): Promise<void> {
  const { runId, payload } = envelope;
  switch (payload.kind) {
    case "run_started":
      await applyRunStarted(tx, runId, payload);
      return;
    case "step_started":
      await applyStepStarted(tx, payload);
      return;
    case "step_finished":
      await applyStepFinished(tx, payload);
      return;
    case "run_finished":
      await applyRunFinished(tx, runId, payload);
      return;
  }
}

async function applyRunStarted(
  tx: Tx,
  runId: string,
  payload: Extract<CicdEventPayload, { kind: "run_started" }>,
): Promise<void> {
  await tx
    .update(cicdRuns)
    .set({
      status: "running",
      worktreePath: payload.worktreePath,
      startedAt: new Date(payload.startedAt),
    })
    .where(eq(cicdRuns.id, runId));
}

async function applyStepStarted(
  tx: Tx,
  payload: Extract<CicdEventPayload, { kind: "step_started" }>,
): Promise<void> {
  await tx
    .update(cicdStepRuns)
    .set({
      status: "running",
      processName: payload.processName,
      logPath: payload.logPath,
      startedAt: new Date(payload.startedAt),
    })
    .where(eq(cicdStepRuns.id, payload.stepRunId));
}

async function applyStepFinished(
  tx: Tx,
  payload: Extract<CicdEventPayload, { kind: "step_finished" }>,
): Promise<void> {
  // Forward `output` only when the strategy produced one — leave the
  // column null for script/ssh so existing rows don't get rewritten by
  // a re-emit (idempotency).
  const updates: {
    status: typeof payload.status;
    exitCode: number | null;
    logOffset: number;
    finishedAt: Date;
    output?: Record<string, unknown>;
  } = {
    status: payload.status,
    exitCode: payload.exitCode,
    logOffset: payload.logOffset,
    finishedAt: new Date(payload.finishedAt),
  };
  if (payload.output != null) {
    updates.output = payload.output;
  }
  await tx
    .update(cicdStepRuns)
    .set(updates)
    .where(eq(cicdStepRuns.id, payload.stepRunId));
}

async function applyRunFinished(
  tx: Tx,
  runId: string,
  payload: Extract<CicdEventPayload, { kind: "run_finished" }>,
): Promise<void> {
  await tx
    .update(cicdRuns)
    .set({
      status: payload.status,
      exitCode: payload.exitCode,
      filesChanged: payload.filesChanged,
      commitSha: payload.commitSha,
      finishedAt: new Date(payload.finishedAt),
    })
    .where(eq(cicdRuns.id, runId));

  // Defense-in-depth: any step rows still non-terminal when the run
  // finishes are orphaned — usually because the controller errored
  // before reaching them (worktree setup, reconciler-on-restart). Flip
  // them to "cancelled" so the UI stops rendering the "Waiting for step
  // to start…" placeholder.
  await tx
    .update(cicdStepRuns)
    .set({
      status: "cancelled",
      finishedAt: new Date(payload.finishedAt),
    })
    .where(
      and(
        eq(cicdStepRuns.runId, runId),
        inArray(cicdStepRuns.status, ["pending", "running"]),
      ),
    );
}
