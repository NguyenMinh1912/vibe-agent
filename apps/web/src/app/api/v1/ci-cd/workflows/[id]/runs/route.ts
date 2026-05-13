import {
  created,
  handler,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { CicdWorkflowIdParamsSchema } from "@/lib/validations/ci-cd-schema";
import { listRuns, triggerRun } from "@/server/ci-cd";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  const runs = await listRuns(id);
  return ok(runs);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  const run = await triggerRun({
    workflowId: id,
    triggeredBy: session.user.id,
  });
  return created(run);
});
