import {
  handler,
  noContent,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import {
  MergePullRequestInputSchema,
  PullRequestParamsSchema,
} from "@/lib/validations/pull-request-schema";
import { getHostClient } from "@/server/host";

export const POST = handler<{ id: string; number: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id, number } = parseParams(await ctx.params, PullRequestParamsSchema);
  const input = await parseJson(req, MergePullRequestInputSchema);
  await getHostClient().mergePullRequest(id, number, input);
  return noContent();
});
