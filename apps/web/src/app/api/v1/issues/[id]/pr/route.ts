import {
  created,
  handler,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreatePrSchema } from "@/lib/validations/issue-schema";
import { getHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreatePrSchema);
  const result = await getHostClient().createPullRequest(id, input);
  return created(result);
});
