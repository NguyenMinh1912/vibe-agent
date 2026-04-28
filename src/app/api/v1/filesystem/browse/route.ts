import { handler, ok, parseQuery, requireSession } from "@/lib/api";
import { BrowseFolderQuerySchema } from "@/lib/validations/filesystem-schema";
import { browseFolder } from "@/server/filesystem";

export const GET = handler(async (req) => {
  await requireSession(req);
  const q = parseQuery(req, BrowseFolderQuerySchema);
  const result = await browseFolder(q);
  return ok(result);
});
