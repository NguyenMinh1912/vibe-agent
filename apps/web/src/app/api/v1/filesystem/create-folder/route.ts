import { created, handler, parseJson, requireSession } from "@/lib/api";
import { CreateFolderInputSchema } from "@/lib/validations/filesystem-schema";
import { getHostClient } from "@/server/host";

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, CreateFolderInputSchema);
  const result = await getHostClient().createFolder(input);
  return created(result);
});
