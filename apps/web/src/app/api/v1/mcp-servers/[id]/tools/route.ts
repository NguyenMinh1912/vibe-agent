import { z } from "zod";

import { handler, ok, parseParams, parseQuery, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { listMcpServerTools } from "@/server/mcp-servers";

const QuerySchema = z.object({
  refresh: z
    .union([z.literal("true"), z.literal("false")])
    .default("false")
    .transform((v) => v === "true"),
});

// Live tool discovery (`tools/list`) against the upstream server.
// Cached in-memory for 60s; pass `?refresh=true` to bypass the cache.
export const GET = handler<{ id: string }>(async (req, ctx) => {
  await requireSession(req);
  const { id } = parseParams(await ctx.params, IdSchema);
  const { refresh } = parseQuery(req, QuerySchema);
  const tools = await listMcpServerTools(id, { noCache: refresh });
  return ok(tools);
});
