import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClientForUser, withHostClient } from "@/server/host";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const host = await getHostClientForUser(auth.user.id);
  const result = await withHostClient(host, () =>
    host.cleanupIssueResources(id),
  );
  return ok(result);
});
