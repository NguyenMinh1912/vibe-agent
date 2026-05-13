import { CicdEventIngestRequestSchema } from "@vibe/host-protocol";

import { handler, ok, parseJson } from "@/lib/api";
import { ingestCicdEvents } from "@/server/ci-cd/ingest";
import { authenticateHostIngest } from "@/server/sessions/agent/ingest";

/**
 * Internal-only endpoint hit by the host service's CI/CD outbox relay.
 * Auth is the same per-host bearer token the agent-events ingest uses
 * (`VIBE_HOST_KEY` → `authenticateHostIngest`); the path is prefixed
 * with `internal` so it's clearly not user-facing and gets no session
 * cookie middleware.
 *
 * Body: `{ batch: CicdEventEnvelope[] }`
 * Response: `{ accepted: [eventId, ...] }` — relay deletes those rows
 * from the host's `cicd_event_outbox`. Anything missing is retried.
 */
export const POST = handler(async (req) => {
  const hostId = await authenticateHostIngest(req);
  const input = await parseJson(req, CicdEventIngestRequestSchema);
  const result = await ingestCicdEvents(input.batch, hostId);
  return ok(result);
});
