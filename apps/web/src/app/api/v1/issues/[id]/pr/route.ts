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
import { getHostClientForUser } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const host = await getHostClientForUser(session.user.id);
  const pr = await host.getIssuePullRequest(id);
  return ok(pr);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const input = await parseJson(req, CreatePrSchema);
  const host = await getHostClientForUser(session.user.id);
  const result = await host.createPullRequest(id, input);
  return created(result);
});
