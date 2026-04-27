import {
  created,
  handler,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreatePrSchema } from "@/lib/validations/issue-schema";
import { createPullRequest } from "@/server/issues";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreatePrSchema);
  const result = await createPullRequest(id, input);
  return created(result);
});
