import { created, handler, parseJson, requireSession } from "@/lib/api";
import { CreateFolderInputSchema } from "@/lib/validations/filesystem-schema";
import { getHostClientForUser } from "@/server/host";

export const POST = handler(async (req) => {
  const session = await requireSession(req);
  const input = await parseJson(req, CreateFolderInputSchema);
  const host = await getHostClientForUser(session.user.id);
  const result = await host.createFolder(input);
  return created(result);
});
