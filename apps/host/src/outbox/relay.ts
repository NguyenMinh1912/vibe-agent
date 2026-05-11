import {
  AgentEventIngestResponseSchema,
  type AgentEventIngestEntry,
} from "@vibe/host-protocol";

import {
  deferOutboxEntries,
  deleteOutboxEntries,
  listDueOutboxEntries,
} from "../db";

/**
 * Periodically drains the host's `event_outbox` to the web app's
 * ingest endpoint. The host SQLite is the source of truth; the relay
 * is a best-effort delivery loop that retries with exponential backoff
 * on failures.
 *
 * Designed so a long web outage just queues events here and pushes
 * them all when web comes back — no log file scraping, no replay logic
 * elsewhere. Each event is delivered exactly once on the receiver
 * because the receiver dedupes by event_id (the host-generated id).
 */

export type RelayConfig = {
  /** e.g. http://127.0.0.1:3000. The relay POSTs to <url>/api/v1/internal/agent-events/ingest. */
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

const DEFAULT_BATCH_SIZE = 100;
const DEFAULT_IDLE_TICK_MS = 1_000;
const DEFAULT_BUSY_TICK_MS = 50;

export type RelayHandle = {
  stop: () => Promise<void>;
};

/**
 * Start the relay loop. Returns a handle whose `stop()` waits for the
 * in-flight tick to finish so the host can exit cleanly without
 * cutting off a partial POST.
 */
export function startOutboxRelay(config: RelayConfig): RelayHandle {
  const baseUrl = config.webBaseUrl.replace(/\/$/, "");
  const url = `${baseUrl}/api/v1/internal/agent-events/ingest`;
  const batchSize = config.batchSize ?? DEFAULT_BATCH_SIZE;
  const idleTickMs = config.idleTickMs ?? DEFAULT_IDLE_TICK_MS;
  const busyTickMs = config.busyTickMs ?? DEFAULT_BUSY_TICK_MS;

  let stopped = false;
  let inflight: Promise<void> | null = null;
  let timer: NodeJS.Timeout | null = null;

  async function runTick(): Promise<void> {
    if (stopped) return;
    let pending = 0;
    try {
      const due = listDueOutboxEntries(batchSize);
      pending = due.length;
      if (pending > 0) {
        await deliver(url, config.apiKey, due);
      }
    } catch (err) {
      // Errors inside listDueOutboxEntries / deliver shouldn't kill the
      // loop — log and let the next tick retry.
      console.error(
        "[outbox-relay] tick failed:",
        err instanceof Error ? err.message : err,
      );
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

async function deliver(
  url: string,
  apiKey: string,
  entries: ReturnType<typeof listDueOutboxEntries>,
): Promise<void> {
  const batch: AgentEventIngestEntry[] = entries.map((entry) => ({
    eventId: entry.eventId,
    sessionId: entry.sessionId,
    seq: entry.seq,
    payload: entry.payload,
    ndjsonOffset: entry.ndjsonOffset,
    createdAt: entry.createdAt,
  }));
  const ids = entries.map((entry) => entry.eventId);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ batch }),
      // 10s is enough for a 100-event batch on a healthy host; web
      // restarts (longer downtime) just leave the batch unACKed and
      // we retry on the next tick.
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    deferOutboxEntries(
      ids,
      err instanceof Error ? err.message : String(err),
    );
    return;
  }

  if (!res.ok) {
    deferOutboxEntries(ids, `HTTP ${res.status} ${res.statusText}`);
    return;
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    deferOutboxEntries(
      ids,
      `bad response body: ${err instanceof Error ? err.message : String(err)}`,
    );
    return;
  }

  // The web envelope wraps {accepted: [...]} in {ok: true, data}.
  const data = (body as { data?: unknown }).data ?? body;
  const parsed = AgentEventIngestResponseSchema.safeParse(data);
  if (!parsed.success) {
    deferOutboxEntries(
      ids,
      `bad response shape: ${parsed.error.issues[0]?.message ?? "unknown"}`,
    );
    return;
  }
  const accepted = new Set(parsed.data.accepted);
  const acked = ids.filter((id) => accepted.has(id));
  const missed = ids.filter((id) => !accepted.has(id));
  if (acked.length > 0) deleteOutboxEntries(acked);
  if (missed.length > 0) {
    deferOutboxEntries(missed, "not acked by receiver");
  }
}
