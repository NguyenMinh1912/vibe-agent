import { CicdEventIngestRequestSchema } from "@vibe/host-protocol";

import { handler, ok, parseJson } from "@/lib/api";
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
 *
 * Phase H1 is the schema + auth handshake only; the real upsert into
 * `cicd_event_log` / `cicd_runs` / `cicd_step_runs` lands in H4.
 * Returning `accepted: []` is a deliberate no-op: the relay will keep
 * re-posting until web is ready to drain.
 */
export const POST = handler(async (req) => {
  const hostId = await authenticateHostIngest(req);
  const input = await parseJson(req, CicdEventIngestRequestSchema);
  // Reference the parsed host so unused-var lints don't fire; H4 will
  // gate every event in the batch on `cicd_runs.hostId === hostId`.
  void hostId;
  void input;
  return ok({ accepted: [] as string[] });
});
