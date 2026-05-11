import {
  handler,
  ok,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { SearchProjectFilesQuerySchema } from "@/lib/validations/filesystem-schema";
import { getHostClientForUser } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const query = parseQuery(req, SearchProjectFilesQuerySchema);
  const host = await getHostClientForUser(session.user.id);
  const entries = await host.searchProjectFiles(id, query);
  return ok(entries);
});
