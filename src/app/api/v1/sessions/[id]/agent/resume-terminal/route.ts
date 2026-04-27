import { handler, noContent, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { resumeAgentInTerminal } from "@/server/sessions";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  await resumeAgentInTerminal(id);
  return noContent();
});
