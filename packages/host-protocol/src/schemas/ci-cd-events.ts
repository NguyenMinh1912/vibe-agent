import { z } from "zod";

/**
 * Events emitted by the host CI/CD runtime, shipped to the web app via
 * the host outbox relay → `/api/v1/internal/ci-cd-events/ingest`.
 *
 * Mirrors `agent-runtime`'s ingest shape (eventId + per-run monotonic
 * `seq`) so the receiver can dedupe with
 * `ON CONFLICT (event_id) DO NOTHING` and detect gaps without asking
 * for replay — the relay retries on its own.
 */

// Status enums mirror the Postgres enums defined in
// apps/web/src/lib/db/schema/ci-cd.ts. Keep both sides in lockstep.
export const CicdRunStatusSchema = z.enum([
  "pending",
  "running",
  "success",
  "failed",
  "cancelled",
]);
export type CicdRunStatus = z.infer<typeof CicdRunStatusSchema>;

export const CicdStepStatusSchema = z.enum([
  "pending",
  "running",
  "success",
  "failed",
  "skipped",
  "cancelled",
]);
export type CicdStepStatus = z.infer<typeof CicdStepStatusSchema>;

// ---- Event payload union ---------------------------------------------

const RunStartedPayloadSchema = z.object({
  kind: z.literal("run_started"),
  worktreePath: z.string().min(1),
  /** ms-epoch on the host clock. */
  startedAt: z.number().int().nonnegative(),
});

const StepStartedPayloadSchema = z.object({
  kind: z.literal("step_started"),
  stepRunId: z.string().min(1).max(64),
  processName: z.string().min(1).max(128),
  logPath: z.string().min(1),
  startedAt: z.number().int().nonnegative(),
});

const StepFinishedPayloadSchema = z.object({
  kind: z.literal("step_finished"),
  stepRunId: z.string().min(1).max(64),
  status: CicdStepStatusSchema,
  /**
   * Exit code of the underlying script/ssh process. `null` only when
   * the host can't observe a real exit (e.g. host crash). The
   * reconciler convention is `137` in that case; this field stays
   * nullable for forward-compat.
   */
  exitCode: z.number().int().nullable(),
  /** Bytes written to the per-step log file when the step finished. */
  logOffset: z.number().int().nonnegative(),
  finishedAt: z.number().int().nonnegative(),
  /**
   * Structured payload the step strategy produced. Read by downstream
   * `condition` steps and surfaced in the run-detail UI. Capped at
   * 64 KiB when serialized; producers must truncate before emit.
   * `null` (or omitted) means the step kind didn't produce a payload.
   */
  output: z.record(z.string(), z.unknown()).nullable().optional(),
});

const RunFinishedPayloadSchema = z.object({
  kind: z.literal("run_finished"),
  status: CicdRunStatusSchema,
  exitCode: z.number().int().nullable(),
  filesChanged: z.number().int().nonnegative(),
  /** sha of the auto-commit if any, otherwise null. */
  commitSha: z.string().nullable(),
  finishedAt: z.number().int().nonnegative(),
});

export const CicdEventPayloadSchema = z.discriminatedUnion("kind", [
  RunStartedPayloadSchema,
  StepStartedPayloadSchema,
  StepFinishedPayloadSchema,
  RunFinishedPayloadSchema,
]);
export type CicdEventPayload = z.infer<typeof CicdEventPayloadSchema>;

// ---- Envelope --------------------------------------------------------

export const CicdEventEnvelopeSchema = z.object({
  eventId: z.string().min(1).max(64),
  runId: z.string().min(1).max(64),
  /** Per-run monotonic; the host's SQLite supplies it. */
  seq: z.number().int().nonnegative(),
  /** ms-epoch on the host clock. */
  createdAt: z.number().int().nonnegative(),
  payload: CicdEventPayloadSchema,
});
export type CicdEventEnvelope = z.infer<typeof CicdEventEnvelopeSchema>;

// ---- Ingest req/resp -------------------------------------------------

export const CicdEventIngestRequestSchema = z.object({
  batch: z.array(CicdEventEnvelopeSchema).min(1).max(500),
});
export type CicdEventIngestRequest = z.infer<
  typeof CicdEventIngestRequestSchema
>;

export const CicdEventIngestResponseSchema = z.object({
  /**
   * Event ids the receiver will not ask for again — either inserted or
   * already present (deduped). The relay deletes these from its outbox.
   * Anything missing should be retried.
   */
  accepted: z.array(z.string().min(1).max(64)),
});
export type CicdEventIngestResponse = z.infer<
  typeof CicdEventIngestResponseSchema
>;
