import {
  handler,
  ok,
  parseParams,
  parseQuery,
  requireSession,
} from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { ScmFileDiffQuerySchema } from "@/lib/validations/scm-schema";
import { getHostClientForUser, withHostClient } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const auth = await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { path, source } = parseQuery(req, ScmFileDiffQuerySchema);
  const host = await getHostClientForUser(auth.user.id);
  const diff = await withHostClient(host, () =>
    host.getScmFileDiff(id, path, source),
  );
  return ok(diff);
});
