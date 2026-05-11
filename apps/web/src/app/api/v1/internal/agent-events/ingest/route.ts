import { AgentEventIngestRequestSchema } from "@vibe/host-protocol";

import { handler, ok, parseJson } from "@/lib/api";
import {
  authenticateHostIngest,
  ingestAgentEvents,
} from "@/server/sessions/agent/ingest";

/**
 * Internal-only endpoint hit by the host service's outbox relay. Auth
 * is the host's per-machine API key (the same `VIBE_HOST_KEY` secret
 * used for the agent-link WS handshake); the path is prefixed with
 * `internal` so it's clearly not user-facing and gets no session
 * cookie middleware.
 *
 * Body: `{ batch: [{ eventId, sessionId, seq, payload, ndjsonOffset, createdAt }] }`
 * Response: `{ accepted: [eventId, ...] }` — relay treats those as
 * delivered and removes them from event_outbox. Anything missing should
 * be retried.
 */
export const POST = handler(async (req) => {
  const hostId = await authenticateHostIngest(req);
  const input = await parseJson(req, AgentEventIngestRequestSchema);
  const result = await ingestAgentEvents(input.batch, hostId);
  return ok(result);
});
