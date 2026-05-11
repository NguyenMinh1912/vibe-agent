import { handler, ok, parseQuery, requireSession } from "@/lib/api";
import { BrowseFolderQuerySchema } from "@/lib/validations/filesystem-schema";
import { getHostClientForUser } from "@/server/host";

export const GET = handler(async (req) => {
  const session = await requireSession(req);
  const q = parseQuery(req, BrowseFolderQuerySchema);
  // Route to the user's selected host (VIBE-87) so the folder picker
  // browses *that* machine's filesystem. When no host is selected we
  // fall through to the legacy in-process / HTTP-host path so existing
  // installs keep working unchanged.
  const host = await getHostClientForUser(session.user.id);
  const result = await host.browseFolder(q);
  return ok(result);
});
