import {
  handler,
  ok,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { ScmFileDiffQuerySchema } from "@/lib/validations/scm-schema";
import { getHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { path, source } = parseQuery(req, ScmFileDiffQuerySchema);
  const diff = await getHostClient().getScmFileDiff(id, path, source);
  return ok(diff);
});
