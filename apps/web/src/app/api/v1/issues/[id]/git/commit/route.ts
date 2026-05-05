import { handler, ok, parseJson, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { ScmCommitSchema } from "@/lib/validations/scm-schema";
import { getHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { message } = await parseJson(req, ScmCommitSchema);
  const result = await getHostClient().scmCommit(id, message);
  return ok(result);
});
