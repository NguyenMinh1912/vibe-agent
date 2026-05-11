import { handler, noContent, parseJson, requireSession } from "@/lib/api";
import { SetActiveHostSchema } from "@/lib/validations/host-schema";
import { setActiveHostForUser } from "@/server/hosts";

/**
 * Persist which host the current user is targeting. `{ hostId: null }`
 * clears the selection (used when the user deletes their last host).
 */
export const PATCH = handler(async (req) => {
  const session = await requireSession(req);
  const { hostId } = await parseJson(req, SetActiveHostSchema);
  await setActiveHostForUser(session.user.id, hostId);
  return noContent();
});
