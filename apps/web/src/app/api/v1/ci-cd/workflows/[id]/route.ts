import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import {
  CicdWorkflowIdParamsSchema,
  UpdateWorkflowSchema,
} from "@/lib/validations/ci-cd-schema";
import { assertCanAccessCicdWorkflow } from "@/server/auth/access";
import {
  deleteWorkflow,
  getWorkflow,
  updateWorkflowSpec,
} from "@/server/ci-cd";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  await assertCanAccessCicdWorkflow(
    session.user.id,
    session.user.role,
    id,
    "view",
  );
  const workflow = await getWorkflow(id);
  return ok(workflow);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  await assertCanAccessCicdWorkflow(
    session.user.id,
    session.user.role,
    id,
    "edit",
  );
  const input = await parseJson(req, UpdateWorkflowSchema);
  const workflow = await updateWorkflowSpec({ id, spec: input.spec });
  return ok(workflow);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  await assertCanAccessCicdWorkflow(
    session.user.id,
    session.user.role,
    id,
    "edit",
  );
  await deleteWorkflow(id);
  return noContent();
});
