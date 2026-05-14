import {
  created,
  handler,
  ok,
  parseParams,
  requireSession,
} from "@/lib/api";
import { CicdWorkflowIdParamsSchema } from "@/lib/validations/ci-cd-schema";
import { assertCanAccessCicdWorkflow } from "@/server/auth/access";
import { listRuns, triggerRun } from "@/server/ci-cd";
import { getHostContextForUser, withHostContext } from "@/server/host";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  await assertCanAccessCicdWorkflow(
    session.user.id,
    session.user.role,
    id,
    "view",
  );
  const runs = await listRuns(id);
  return ok(runs);
});

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  await assertCanAccessCicdWorkflow(
    session.user.id,
    session.user.role,
    id,
    "edit",
  );
  // Bind the user's active host into AsyncLocalStorage so triggerRun's
  // `currentHostId()` resolves to it; otherwise CICD_RUN_ON_HOST trips
  // the "no host paired" guard even when the user has linked a host.
  const hostCtx = await getHostContextForUser(session.user.id);
  const run = await withHostContext(hostCtx, () =>
    triggerRun({
      workflowId: id,
      triggeredBy: session.user.id,
    }),
  );
  return created(run);
});
