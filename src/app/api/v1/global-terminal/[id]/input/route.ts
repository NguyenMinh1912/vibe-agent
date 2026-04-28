import {
  handler,
  noContent,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import {
  GlobalTerminalIdParamsSchema,
  GlobalTerminalInputSchema,
} from "@/lib/validations/global-terminal-schema";
import { sendGlobalTerminalInput } from "@/server/terminal";

export const POST = handler<{ id: string }>(async (req, ctx) => {
  const session = await requireSession(req);
  const { id } = parseParams(await ctx.params, GlobalTerminalIdParamsSchema);
  const body = await parseJson(req, GlobalTerminalInputSchema);
  await sendGlobalTerminalInput(id, session.user.id, body.data);
  return noContent();
});
