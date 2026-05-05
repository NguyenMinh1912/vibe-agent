import {
  handler,
  ok,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { ListProjectPullRequestsQuerySchema } from "@/lib/validations/pull-request-schema";
import { getHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const query = parseQuery(req, ListProjectPullRequestsQuerySchema);
  const { items, total } = await getHostClient().listProjectPullRequests(
    id,
    query,
  );
  return ok(items, {
    meta: { page: query.page, pageSize: query.pageSize, total },
  });
});
