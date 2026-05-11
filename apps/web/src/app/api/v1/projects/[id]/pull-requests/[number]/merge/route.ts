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
import { getHostClientForUser, withHostClient } from "@/server/host";

export const POST = handler<{ id: string; number: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id, number } = parseParams(await ctx.params, PullRequestParamsSchema);
  const input = await parseJson(req, MergePullRequestInputSchema);
  const host = await getHostClientForUser(auth.user.id);
  await withHostClient(host, () => host.mergePullRequest(id, number, input));
  return noContent();
});
