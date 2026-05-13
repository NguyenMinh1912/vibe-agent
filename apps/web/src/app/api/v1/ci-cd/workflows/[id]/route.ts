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
import {
  deleteWorkflow,
  getWorkflow,
  updateWorkflowSpec,
} from "@/server/ci-cd";

export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  const workflow = await getWorkflow(id);
  return ok(workflow);
});

export const PATCH = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  const input = await parseJson(req, UpdateWorkflowSchema);
  const workflow = await updateWorkflowSpec({ id, spec: input.spec });
  return ok(workflow);
});

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, CicdWorkflowIdParamsSchema);
  await deleteWorkflow(id);
  return noContent();
});
