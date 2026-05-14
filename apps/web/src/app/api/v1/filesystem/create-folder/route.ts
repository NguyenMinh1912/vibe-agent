import { created, handler, parseJson, requireSession } from "@/lib/api";
import { CreateFolderInputSchema } from "@/lib/validations/filesystem-schema";
import { getHostClientForUserStrict } from "@/server/host";

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateFolderInputSchema);
  // Strict resolution (VIBE-169) — see browse/route.ts.
  const host = await getHostClientForUserStrict(session.user.id);
  const result = await host.createFolder(input);
  return created(result);
});
