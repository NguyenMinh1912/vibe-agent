import { AgentEventIngestRequestSchema } from "@vibe/host-protocol";

import { handler, ok, parseJson } from "@/lib/api";
import {
  assertHostIngestAuthorized,
  ingestAgentEvents,
} from "@/server/sessions/agent/ingest";

/**
 * Internal-only endpoint hit by the host service's outbox relay. Auth
 * is the same shared HOST_SERVICE_TOKEN that the web side uses to call
 * host endpoints; the path is prefixed with `internal` so it's clearly
 * not user-facing and gets no session/cookie middleware.
 *
 * Body: `{ batch: [{ eventId, sessionId, seq, payload, ndjsonOffset, createdAt }] }`
 * Response: `{ accepted: [eventId, ...] }` — relay treats those as
 * delivered and removes them from event_outbox. Anything missing should
 * be retried.
 */
export const POST = handler(async (req) => {
  assertHostIngestAuthorized(req);
  const input = await parseJson(req, AgentEventIngestRequestSchema);
  const result = await ingestAgentEvents(input.batch);
  return ok(result);
});
