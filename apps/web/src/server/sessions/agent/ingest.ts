import "server-only";

import type { AgentEventIngestEntry } from "@vibe/host-protocol";
import { inArray } from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { sessions } from "@/lib/db/schema/sessions";
import { findHostByTokenHash } from "@/server/host-agent/repository";
import { hashHostKey } from "@/server/host-agent/token";

import type { AgentRunStatus } from "@/lib/validations/session-schema";

import {
  insertAgentEvent,
  nextAgentSeq,
} from "../agent.repository";
import { updateSession } from "../session.repository";

import type { CliTurnStatus } from "@vibe/cli-agents";
import { getCliAdapter } from "@vibe/cli-agents";

import {
  autoCommitCliTurn,
  maybeUpdateConversationTitle,
  postCliTurnComment,
  recordTurn,
  takeCliTurnComment,
} from "./cli-finalize";
import { applyPendingQuestionForEvent } from "./pending-question";
import { getAgentBus, getAgentStore } from "./singleton";
import { updateSessionAndPublish } from "./session-state";

// Per-session last-known CLI run status, mirroring the in-process
// watcher's `lastStatus`. Only the running→succeeded transition triggers
// turn-end finalisation, so a redelivered (un-acked) event whose status
// is already recorded won't double-post a comment. Module-level because
// the web process is the single ingest consumer.
const lastCliStatus = new Map<string, AgentRunStatus>();

// Recursively replace U+0000 (NUL) inside any string value. Postgres
// jsonb/text reject NUL bytes ("invalid byte sequence", SQLSTATE 22021)
// but the host's SQLite stores them happily, so a single NUL emitted by
// claude (e.g. inside captured tool output) jams the outbox: the insert
// keeps failing on receive and the host keeps retrying. Stripping at the
// ingest boundary is cheap, idempotent, and only mutates payloads that
// would otherwise never persist.
function stripNullBytes<T>(value: T): T {
  if (typeof value === "string") {
    return (value.includes("\u0000") ? value.replace(/\u0000/g, "") : value) as T;
  }
  if (Array.isArray(value)) {
    let mutated = false;
    const out = value.map((item) => {
      const next = stripNullBytes(item);
      if (next !== item) mutated = true;
      return next;
    });
    return (mutated ? out : value) as T;
  }
  if (value !== null && typeof value === "object") {
    let mutated = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const next = stripNullBytes(v);
      if (next !== v) mutated = true;
      out[k] = next;
    }
    return (mutated ? (out as T) : value);
  }
  return value;
}

// Drizzle's "Failed query: <SQL>" message hides the real postgres error
// (code, detail, constraint) on err.cause. Pull those out so the log
// line is actually diagnosable and so we can classify permanent vs
// transient failures.
type PgErrorShape = {
  code?: string;
  message?: string;
  detail?: string;
  constraint?: string;
};
function pgErrorInfo(err: unknown): PgErrorShape {
  if (!err || typeof err !== "object") return {};
  const cause = (err as { cause?: unknown }).cause;
  const src = (cause && typeof cause === "object" ? cause : err) as Record<
    string,
    unknown
  >;
  return {
    code: typeof src.code === "string" ? src.code : undefined,
    message: typeof src.message === "string" ? src.message : undefined,
    detail: typeof src.detail === "string" ? src.detail : undefined,
    constraint:
      typeof src.constraint === "string" ? src.constraint : undefined,
  };
}

// SQLSTATEs we will never recover from by retrying — ACK them so the
// host's outbox prunes the row, and emit a structured warning so the
// data loss is visible. Anything else (connection drops, serialization
// failures, lock timeouts) stays on the retry path.
function isPermanentPgError(code: string | undefined): boolean {
  if (!code) return false;
  // 22xxx — data exception (includes 22021 invalid byte sequence /
  // untranslatable character, 22001 string_data_right_truncation, 22P02
  // invalid_text_representation, etc.).
  if (code.startsWith("22")) return true;
  // 23502 not_null_violation, 23503 foreign_key_violation,
  // 23514 check_violation. 23505 unique_violation is excluded — it
  // means the row already exists, which the repository already handles
  // by returning the existing row; if we get here with 23505 something
  // odd is going on, but retrying still won't help, so treat as
  // permanent.
  if (code === "23502" || code === "23503" || code === "23514" || code === "23505") {
    return true;
  }
  return false;
}

// Pull the latest in-progress todo label from a TodoWrite assistant
// event, mirroring the WS path's logic in event-store.ts. Kept inline
// here so the ingest route doesn't import the store class (which owns
// its own write-queue we don't want to engage twice).
function pickTodoFromAssistantEvent(rawEvent: unknown): string | null | undefined {
  if (!rawEvent || typeof rawEvent !== "object") return undefined;
  const ev = rawEvent as { type?: unknown; message?: unknown };
  if (ev.type !== "assistant") return undefined;
  const msg = ev.message as { content?: unknown } | undefined;
  const content = msg?.content;
  if (!Array.isArray(content)) return undefined;
  let next: string | null | undefined = undefined;
  for (const block of content) {
    if (!block || typeof block !== "object") continue;
    const b = block as Record<string, unknown>;
    if (b.type !== "tool_use") continue;
    if (b.name !== "TodoWrite") continue;
    const todos = (b.input as { todos?: unknown })?.todos;
    if (!Array.isArray(todos)) continue;
    let activeNext: string | null = null;
    for (const raw of todos) {
      if (!raw || typeof raw !== "object") continue;
      const t = raw as Record<string, unknown>;
      if (t.status !== "in_progress") continue;
      const active = typeof t.activeForm === "string" ? t.activeForm.trim() : "";
      if (active) {
        activeNext = active;
        continue;
      }
      const cnt = typeof t.content === "string" ? t.content.trim() : "";
      if (cnt) activeNext = cnt;
    }
    next = activeNext;
  }
  return next;
}

// Apply one CLI turn-lifecycle signal in the ingest path, mirroring the
// in-process watcher's per-line handling: toggle the pending-question dot,
// drive `agentRunStatus` (auto-committing on the running→succeeded edge), and
// accumulate the turn's final-message comment. Fed by both the generic
// event-line path (status re-derived from the persisted event via parseLine)
// and the codex `cli-turn` marker (status carried directly, no event). The
// end-of-batch flush in {@link ingestAgentEvents} posts any comment left
// buffered when the batch drained.
async function applyCliTurnSignal(
  sessionId: string,
  meta: { issueId: string; agentId: string | null },
  signal: {
    status: CliTurnStatus | null;
    turnText: string | null;
    eventForPendingQuestion: unknown;
  },
): Promise<void> {
  await applyPendingQuestionForEvent({
    sessionId,
    issueId: meta.issueId,
    event: signal.eventForPendingQuestion,
    status: signal.status,
  });
  if (signal.status && signal.status !== lastCliStatus.get(sessionId)) {
    lastCliStatus.set(sessionId, signal.status);
    try {
      await updateSessionAndPublish(sessionId, {
        agentRunStatus: signal.status,
        ...(signal.status === "succeeded" ? { currentTask: null } : {}),
      });
    } catch (err) {
      console.error(
        "[ingest] failed to update cli run status",
        err instanceof Error ? err.message : err,
      );
    }
    // Auto-commit on the turn-end transition (deduped by the status guard).
    // The final-message comment is accumulated below and posted once the
    // end-of-turn group has drained — see the end-of-batch flush.
    if (signal.status === "succeeded") {
      await autoCommitCliTurn(sessionId, meta.issueId);
    }
  }
  // Accumulate the turn's final message across its multi-line end-of-turn
  // group. If a new turn started over a still-buffered end-of-turn, post that
  // previous turn's comment before moving on.
  const carried = recordTurn(sessionId, {
    status: signal.status,
    turnText: signal.turnText,
  });
  if (carried) {
    await postCliTurnComment(
      { sessionId, issueId: meta.issueId, agentId: meta.agentId },
      carried,
    );
  }
}

/**
 * Persist a batch of host-side agent events into Postgres idempotently
 * (ON CONFLICT (event_id) DO NOTHING) and run the same downstream side
 * effects the WS dual-write path runs: broadcast on the in-memory bus
 * for browser SSE, and refresh `sessions.current_task` when the event
 * is a TodoWrite that updated the active todo.
 *
 * Returns the list of event ids the relay can mark delivered. We
 * accept everything in the batch — duplicates are silently skipped on
 * insert, missing sessions are tolerated (FK violation reported as a
 * warning, still acked so the outbox prunes the row), and
 * unique-constraint conflicts on (session_id, seq) reuse the existing
 * row. The relay's responsibility is not to retry already-delivered
 * events.
 */
export async function ingestAgentEvents(
  batch: AgentEventIngestEntry[],
  authHostId: string,
): Promise<{ accepted: string[] }> {
  // Verify every sessionId in the batch is owned by the authenticated
  // host. A compromised host's key must not be able to inject events
  // for sessions on other hosts. Unknown sessionIds are tolerated —
  // they'll FK-fail on insert and get acked anyway (the host's outbox
  // is allowed to forget them).
  const uniqueSessionIds = Array.from(new Set(batch.map((e) => e.sessionId)));
  // sessionId → metadata needed for CLI turn-end finalisation. Empty for
  // unknown sessions (tolerated: their events FK-fail and get acked).
  const sessionMeta = new Map<
    string,
    { issueId: string; agentId: string | null; runtime: string }
  >();
  if (uniqueSessionIds.length > 0) {
    const owned = await db
      .select({
        id: sessions.id,
        hostId: sessions.hostId,
        issueId: sessions.issueId,
        agentId: sessions.agentId,
        runtime: sessions.agentRuntime,
      })
      .from(sessions)
      .where(inArray(sessions.id, uniqueSessionIds));
    const foreign = owned.filter(
      (row) => row.hostId != null && row.hostId !== authHostId,
    );
    if (foreign.length > 0) {
      throw ApiError.forbidden(
        `host ${authHostId} cannot ingest events for sessions on another host`,
      );
    }
    for (const row of owned) {
      sessionMeta.set(row.id, {
        issueId: row.issueId,
        agentId: row.agentId,
        runtime: row.runtime,
      });
    }
  }
  const bus = getAgentBus();
  const store = getAgentStore();
  // touch store so its singleton is constructed; the ingest path doesn't
  // funnel through its write-queue (the host's seq is authoritative
  // here) but we still want the same module instance.
  void store;

  const accepted: string[] = [];

  // CLI sessions touched this batch → metadata for the end-of-batch
  // turn-comment flush below.
  const touchedCli = new Map<
    string,
    { issueId: string; agentId: string | null; runtime: string }
  >();

  // Process serially so per-session side-effects (currentTask refresh,
  // bus broadcast order) match arrival order. The host's outbox sends
  // batches that are already seq-ordered.
  for (const entry of batch) {
    // Postgres jsonb/text reject NUL bytes; SQLite on the host accepts
    // them. Sanitize once at this boundary so a single offending byte
    // (which has been observed in claude tool output) doesn't park the
    // event in the host's outbox forever.
    const safePayload = stripNullBytes(entry.payload);

    // claude's auto-generated session title, relayed by the host's cli tailer.
    // Mirror it onto conversation issues (VIBE-307) and ack without persisting
    // or broadcasting — it's metadata, not a timeline event.
    if (
      safePayload &&
      typeof safePayload === "object" &&
      (safePayload as { type?: unknown }).type === "ai-title"
    ) {
      const aiTitle = (safePayload as { aiTitle?: unknown }).aiTitle;
      const meta = sessionMeta.get(entry.sessionId);
      if (meta && typeof aiTitle === "string") {
        await maybeUpdateConversationTitle(
          { sessionId: entry.sessionId, issueId: meta.issueId },
          aiTitle,
        );
      }
      accepted.push(entry.eventId);
      continue;
    }

    // codex turn-lifecycle marker (status / final text / discovered session
    // id on a transcript line with no timeline event). Drive run-status +
    // turn finalisation and ack WITHOUT persisting/broadcasting — like
    // ai-title, it's metadata, not a timeline event.
    if (
      safePayload &&
      typeof safePayload === "object" &&
      (safePayload as { type?: unknown }).type === "cli-turn"
    ) {
      const meta = sessionMeta.get(entry.sessionId);
      if (meta) {
        const turn = safePayload as {
          status?: CliTurnStatus | null;
          turnText?: string | null;
          agentSessionId?: string | null;
        };
        // Persist the CLI's own discovered conversation id (codex's rollout
        // id) so a later resume can find it — once, when it first appears.
        if (turn.agentSessionId) {
          try {
            await updateSession(entry.sessionId, {
              agentClaudeSessionId: turn.agentSessionId,
            });
          } catch (err) {
            console.error(
              "[ingest] failed to persist discovered cli session id",
              err instanceof Error ? err.message : err,
            );
          }
        }
        await applyCliTurnSignal(entry.sessionId, meta, {
          status: turn.status ?? null,
          turnText: turn.turnText ?? null,
          eventForPendingQuestion: safePayload,
        });
        touchedCli.set(entry.sessionId, meta);
      }
      accepted.push(entry.eventId);
      continue;
    }

    let row;
    try {
      // Use the host's seq directly — it's per-session monotonic and
      // matches the WS path's seq assignment, so the (session_id, seq)
      // unique constraint dedupes if the WS path got there first.
      row = await insertAgentEvent({
        sessionId: entry.sessionId,
        seq: entry.seq,
        event: safePayload as object,
        eventId: entry.eventId,
        createdAt: new Date(entry.createdAt),
      });
    } catch (err) {
      // Drizzle wraps the postgres error; the real SQLSTATE lives on
      // err.cause. Classify so we don't retry forever on poison rows.
      const pg = pgErrorInfo(err);
      const msg = err instanceof Error ? err.message : String(err);
      if (isPermanentPgError(pg.code)) {
        // ACK so the host's outbox stops resending this row; log loudly
        // so the data loss is visible.
        accepted.push(entry.eventId);
        console.warn("[ingest] dropping permanent failure", {
          eventId: entry.eventId,
          sessionId: entry.sessionId,
          seq: entry.seq,
          code: pg.code,
          constraint: pg.constraint,
          detail: pg.detail,
          message: pg.message,
        });
        continue;
      }
      // Transient (connection, serialization, lock timeout, unknown):
      // skip and let the relay retry on its next tick.
      console.error("[ingest] failed to insert agent event", {
        eventId: entry.eventId,
        sessionId: entry.sessionId,
        seq: entry.seq,
        code: pg.code,
        constraint: pg.constraint,
        detail: pg.detail,
        cause: pg.message,
        err: msg,
      });
      continue;
    }

    accepted.push(entry.eventId);

    // Bus broadcast for SSE subscribers. seq comes from the persisted
    // row (matches host) so client-side ordering is consistent across
    // the WS dual-write and the ingest paths.
    bus.broadcast(entry.sessionId, {
      id: row.id,
      seq: row.seq,
      event: row.event,
      createdAt: row.createdAt.toISOString(),
    });

    const nextTask = pickTodoFromAssistantEvent(safePayload);
    if (nextTask !== undefined) {
      try {
        await updateSessionAndPublish(entry.sessionId, {
          currentTask: nextTask,
        });
      } catch (err) {
        console.error(
          "[ingest] failed to update session currentTask",
          err instanceof Error ? err.message : err,
        );
      }
    }

    // Paired-host CLI sessions have no run_status channel (that's the SDK
    // runtime's path) — instead we reconstruct turn lifecycle from the
    // relayed transcript events here, mirroring the in-process watcher:
    // drive agentRunStatus and, on a finished turn, run the same finalise
    // (issue comment, auto-commit, in_review bump) the SDK runner does.
    const meta = sessionMeta.get(entry.sessionId);
    const cliAdapter = meta ? getCliAdapter(meta.runtime) : undefined;
    if (meta && cliAdapter) {
      // Re-derive the turn signal from the persisted event (claude carries
      // its status on the assistant line; codex's textEvents carry none —
      // their status arrives via the `cli-turn` marker handled above).
      const parsed = cliAdapter.parseLine(safePayload);
      await applyCliTurnSignal(entry.sessionId, meta, {
        status: parsed?.status ?? null,
        turnText: parsed?.turnText ?? null,
        eventForPendingQuestion: safePayload,
      });
      touchedCli.set(entry.sessionId, meta);
    }
  }

  // Flush any buffered end-of-turn comments now the batch has drained. A
  // finished turn's text block can trail its first end_turn line by one or
  // more events; deferring to here lets the whole group land before we post.
  for (const [sessionId, meta] of touchedCli) {
    const body = takeCliTurnComment(sessionId);
    if (body) {
      await postCliTurnComment(
        { sessionId, issueId: meta.issueId, agentId: meta.agentId },
        body,
      );
    }
  }

  // Touch nextAgentSeq so its existence is preserved even when not
  // imported elsewhere — kept around for the ws path; pruning it lives
  // in Phase E.
  void nextAgentSeq;

  return { accepted };
}

/**
 * Authenticate an inbound ingest request against the per-host API key
 * (the same secret used for the agent-link WS handshake). Returns the
 * authenticated hostId. Callers should pass this through to
 * {@link ingestAgentEvents} so each batch is gated to sessions that
 * actually belong to the calling host.
 */
export async function authenticateHostIngest(req: Request): Promise<string> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) {
    throw ApiError.unauthorized("missing host bearer token");
  }
  const plaintext = match[1].trim();
  if (!plaintext) {
    throw ApiError.unauthorized("missing host bearer token");
  }
  const host = await findHostByTokenHash(hashHostKey(plaintext));
  if (!host) {
    throw ApiError.unauthorized("invalid host bearer token");
  }
  return host.id;
}
