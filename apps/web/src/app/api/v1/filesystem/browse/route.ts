import { handler, ok, parseQuery, requireSession } from "@/lib/api";
import { BrowseFolderQuerySchema } from "@/lib/validations/filesystem-schema";
import { getHostClientForUserStrict } from "@/server/host";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const q = parseQuery(req, BrowseFolderQuerySchema);
  // Route to the user's selected host (VIBE-87). Strict resolution
  // (VIBE-169) — a user with no host or with a stale `active_host_id`
  // must NOT silently fall through to the in-process client, which in a
  // co-located deployment is the host owner's filesystem.
  const host = await getHostClientForUserStrict(session.user.id);
  const result = await host.browseFolder(q);
  return ok(result);
});
