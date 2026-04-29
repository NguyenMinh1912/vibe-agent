import "server-only";

import type { NewSession } from "@/lib/db/schema/sessions";

import { toSessionDTO } from "../session.dto";
import { publishSessionEvent } from "../session.events";
import { updateSession } from "../session.repository";

// Updates the session row and pushes a `session.updated` event to any
// issue-scoped subscribers, so the sessions list can show run-status badges
// in realtime.
export async function updateSessionAndPublish(
  sessionId: string,
  patch: Partial<NewSession>,
): Promise<void> {
  const updated = await updateSession(sessionId, patch);
  if (!updated) return;
  publishSessionEvent(updated.issueId, {
    type: "session.updated",
    session: toSessionDTO(updated),
  });
}
