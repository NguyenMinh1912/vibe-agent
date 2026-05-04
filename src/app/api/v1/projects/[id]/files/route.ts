import {
  handler,
  ok,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { SearchProjectFilesQuerySchema } from "@/lib/validations/filesystem-schema";
import { searchProjectFiles } from "@/server/filesystem";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const query = parseQuery(req, SearchProjectFilesQuerySchema);
  const entries = await searchProjectFiles(id, query);
  return ok(entries);
});
