import {
  handler,
  ok,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { ListProjectPullRequestsQuerySchema } from "@/lib/validations/pull-request-schema";
import { getHostClientForUser, withHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const query = parseQuery(req, ListProjectPullRequestsQuerySchema);
  const host = await getHostClientForUser(auth.user.id);
  const { items, total } = await withHostClient(host, () =>
    host.listProjectPullRequests(id, query),
  );
  return ok(items, {
    meta: { page: query.page, pageSize: query.pageSize, total },
  });
});
