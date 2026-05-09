import {
  handler,
  noContent,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { ScmPathsSchema } from "@/lib/validations/scm-schema";
import { getHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { paths } = await parseJson(req, ScmPathsSchema);
  await getHostClient().scmDiscardChanges(id, paths);
  return noContent();
});
