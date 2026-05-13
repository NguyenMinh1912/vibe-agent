import {
  AgentEventIngestResponseSchema,
  CicdEventIngestResponseSchema,
  type AgentEventIngestEntry,
  type CicdEventEnvelope,
} from "@vibe/host-protocol";

import {
  deferOutboxEntries,
  deleteOutboxEntries,
  listDueOutboxEntries,
} from "../db";
import {
  deferCicdOutbox,
  deleteCicdOutbox,
  listDueCicdOutbox,
  type CicdOutboxEntry,
} from "../ci-cd/repository";
import { createLogger } from "../lib/log";
import {
  OUTBOX_BATCH_SIZE,
  OUTBOX_BUSY_TICK_MS,
  OUTBOX_DELIVERY_TIMEOUT_MS,
  OUTBOX_IDLE_TICK_MS,
} from "../lib/timings";

/**
 * Periodically drains a host SQLite outbox to a web ingest endpoint.
 * The host's SQLite is the source of truth; this loop is best-effort
 * delivery with exponential backoff on failures.
 *
 * Designed so a long web outage just queues events here and pushes
 * them all when web comes back. Each event is delivered exactly once
 * on the receiver because the receiver dedupes by event_id.
 *
 * Two flavours run side-by-side in production:
 *  - agent events: drains `event_outbox` → `/api/v1/internal/agent-events/ingest`
 *  - CI/CD events: drains `cicd_event_outbox` → `/api/v1/internal/ci-cd-events/ingest`
 *
 * Both go through the generic `runRelay` core; only the table-specific
 * adapters change.
 */

export type RelayConfig = {
  /** e.g. http://127.0.0.1:3000. The endpoint path is appended by the factory. */
  webBaseUrl: string;
  /**
   * This host's API key — the plaintext `VIBE_HOST_KEY` secret that
   * authenticates the agent-link WS handshake. The web ingest endpoint
   * hashes it and looks up the host row, so events are attributed to
   * exactly the calling host.
   */
  apiKey: string;
  /** Max events per POST. Receiver caps the schema at 500 too. */
  batchSize?: number;
  /** Tick interval in ms when the outbox is empty. */
  idleTickMs?: number;
  /** Tick interval in ms when there's still backlog after a tick. */
  busyTickMs?: number;
};


export type RelayHandle = {
  stop: () => Promise<void>;
};

/**
 * Backwards-compat alias for the agent-events relay. Existing callers
 * (`apps/host/src/index.ts`) keep working without changes.
 */
export function startOutboxRelay(config: RelayConfig): RelayHandle {
  return startAgentEventOutboxRelay(config);
}

export function startAgentEventOutboxRelay(config: RelayConfig): RelayHandle {
  return startRelay<ReturnType<typeof listDueOutboxEntries>[number]>(
    {
      name: "agent-events",
      endpointPath: "/api/v1/internal/agent-events/ingest",
      listDue: (limit) => listDueOutboxEntries(limit),
      toEventId: (entry) => entry.eventId,
      toBatchBody: (entries) => {
        const batch: AgentEventIngestEntry[] = entries.map((entry) => ({
          eventId: entry.eventId,
          sessionId: entry.sessionId,
          seq: entry.seq,
          payload: entry.payload,
          ndjsonOffset: entry.ndjsonOffset,
          createdAt: entry.createdAt,
        }));
        return { batch };
      },
      parseAccepted: (data) => {
        const parsed = AgentEventIngestResponseSchema.safeParse(data);
        if (!parsed.success) {
          return {
            ok: false,
            error:
              parsed.error.issues[0]?.message ?? "unknown ingest response",
          };
        }
        return { ok: true, accepted: parsed.data.accepted };
      },
      deleteAccepted: deleteOutboxEntries,
      deferFailed: deferOutboxEntries,
    },
    config,
  );
}

export function startCicdEventOutboxRelay(config: RelayConfig): RelayHandle {
  return startRelay<CicdOutboxEntry>(
    {
      name: "ci-cd-events",
      endpointPath: "/api/v1/internal/ci-cd-events/ingest",
      listDue: (limit) => listDueCicdOutbox(limit),
      toEventId: (entry) => entry.eventId,
      toBatchBody: (entries) => {
        const batch: CicdEventEnvelope[] = entries.map((entry) => ({
          eventId: entry.eventId,
          runId: entry.runId,
          seq: entry.seq,
          createdAt: entry.createdAt,
          payload: entry.payload,
        }));
        return { batch };
      },
      parseAccepted: (data) => {
        const parsed = CicdEventIngestResponseSchema.safeParse(data);
        if (!parsed.success) {
          return {
            ok: false,
            error:
              parsed.error.issues[0]?.message ?? "unknown ingest response",
          };
        }
        return { ok: true, accepted: parsed.data.accepted };
      },
      deleteAccepted: deleteCicdOutbox,
      deferFailed: deferCicdOutbox,
    },
    config,
  );
}

// ---- Generic loop ---------------------------------------------------

type RelayDef<E> = {
  name: string;
  endpointPath: string;
  listDue: (limit: number) => E[];
  toEventId: (entry: E) => string;
  toBatchBody: (entries: E[]) => unknown;
  parseAccepted: (
    data: unknown,
  ) => { ok: true; accepted: string[] } | { ok: false; error: string };
  deleteAccepted: (eventIds: string[]) => void;
  deferFailed: (eventIds: string[], error: string, now?: number) => void;
};

function startRelay<E>(def: RelayDef<E>, config: RelayConfig): RelayHandle {
  const baseUrl = config.webBaseUrl.replace(/\/$/, "");
  const url = `${baseUrl}${def.endpointPath}`;
  const batchSize = config.batchSize ?? OUTBOX_BATCH_SIZE;
  const idleTickMs = config.idleTickMs ?? OUTBOX_IDLE_TICK_MS;
  const busyTickMs = config.busyTickMs ?? OUTBOX_BUSY_TICK_MS;
  const log = createLogger(`outbox-relay:${def.name}`);

  let stopped = false;
  let inflight: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function runTick(): Promise<void> {
    if (stopped) return;
    let pending = 0;
    try {
      const due = def.listDue(batchSize);
      pending = due.length;
      if (pending > 0) {
        await deliver(def, url, config.apiKey, due);
      }
    } catch (err) {
      log.error("tick failed", err);
    } finally {
      if (!stopped) {
        const delay = pending >= batchSize ? busyTickMs : idleTickMs;
        timer = setTimeout(() => void schedule(), delay);
      }
    }
  }

  async function schedule(): Promise<void> {
    if (stopped) return;
    inflight = runTick();
    await inflight;
    inflight = null;
  }

  // Kick the loop off on next tick so the caller has a chance to wire
  // up `stop()` before we start hammering the web URL.
  timer = setTimeout(() => void schedule(), 0);

  return {
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (inflight) await inflight.catch(() => {});
    },
  };
}

async function deliver<E>(
  def: RelayDef<E>,
  url: string,
  apiKey: string,
  entries: E[],
): Promise<void> {
  const body = def.toBatchBody(entries);
  const ids = entries.map(def.toEventId);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
      // 10s is enough for a 100-event batch on a healthy host; web
      // restarts (longer downtime) just leave the batch unACKed and
      // we retry on the next tick.
      signal: AbortSignal.timeout(OUTBOX_DELIVERY_TIMEOUT_MS),
    });
  } catch (err) {
    def.deferFailed(
      ids,
      err instanceof Error ? err.message : String(err),
    );
    return;
  }

  if (!res.ok) {
    def.deferFailed(ids, `HTTP ${res.status} ${res.statusText}`);
    return;
  }

  let data: unknown;
  try {
    const raw = (await res.json()) as { data?: unknown };
    // Web envelope wraps {accepted: [...]} in {ok: true, data}.
    data = raw.data ?? raw;
  } catch (err) {
    def.deferFailed(
      ids,
      `bad response body: ${err instanceof Error ? err.message : String(err)}`,
    );
    return;
  }

  const parsed = def.parseAccepted(data);
  if (!parsed.ok) {
    def.deferFailed(ids, `bad response shape: ${parsed.error}`);
    return;
  }

  const accepted = new Set(parsed.accepted);
  const acked = ids.filter((id) => accepted.has(id));
  const missed = ids.filter((id) => !accepted.has(id));
  if (acked.length > 0) def.deleteAccepted(acked);
  if (missed.length > 0) def.deferFailed(missed, "not acked by receiver");
}
