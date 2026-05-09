import {
  created,
  handler,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { CreatePrSchema } from "@/lib/validations/issue-schema";
import { getHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const pr = await getHostClient().getIssuePullRequest(id);
  return ok(pr);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreatePrSchema);
  const result = await getHostClient().createPullRequest(id, input);
  return created(result);
});
