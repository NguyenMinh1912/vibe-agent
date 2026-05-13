import { handler, ok, parseJson, requireSession } from "@/lib/api";
import { ValidateWorkflowSchema } from "@/lib/validations/ci-cd-schema";
import { validateWorkflowSpec } from "@/server/ci-cd";

export const POST = handler(async (req) => {
  await requireSession(req);
  const input = await parseJson(req, ValidateWorkflowSchema);
  const result = validateWorkflowSpec(input.spec);
  // Always returns 200 so the editor can render errors inline without
  // having to distinguish "invalid spec" from "server error". Failure is
  // signalled by `result.ok === false`.
  return ok(result);
});
