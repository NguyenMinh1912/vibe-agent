import {
  handler,
  noContent,
  parseParams,
  requireSession,
} from "@/lib/api";
import { GlobalTerminalIdParamsSchema } from "@/lib/validations/global-terminal-schema";
import { deleteGlobalTerminal } from "@/server/terminal";

export const DELETE = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, GlobalTerminalIdParamsSchema);
  await deleteGlobalTerminal(id);
  return noContent();
});
