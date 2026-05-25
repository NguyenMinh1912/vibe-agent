import { handler, ok, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { revealMcpServerById } from "@/server/mcp-servers";

// Returns the server including the decrypted headers. Separate from the
// regular GET so the headers don't leak into the standard list/detail
// payloads — the UI only fetches this when opening the edit dialog.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const server = await revealMcpServerById(id);
  return ok(server);
});
