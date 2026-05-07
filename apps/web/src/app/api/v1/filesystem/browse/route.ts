import { handler, ok, parseQuery, requireSession } from "@/lib/api";
import { BrowseFolderQuerySchema } from "@/lib/validations/filesystem-schema";
import { getHostClient } from "@/server/host";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, BrowseFolderQuerySchema);
  const result = await getHostClient().browseFolder(q);
  return ok(result);
});
