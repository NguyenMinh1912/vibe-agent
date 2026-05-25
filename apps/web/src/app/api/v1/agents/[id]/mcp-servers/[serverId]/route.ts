import { z } from "zod";

import {
  handler,
  noContent,
  ok,
  parseJson,
  parseParams,
  requireSession,
} from "@/lib/api";
import { SetAgentMcpServerToolsSchema } from "@/lib/validations/mcp-server-schema";
import {
  removeAgentMcpServer,
  setAgentMcpServerTools,
} from "@/server/mcp-servers";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  serverId: z.string().uuid(),
});

export const PUT = handler<{ id: string; serverId: string }>(
  async (req, ctx) => {
    await requireSession(req);
    const { id, serverId } = parseParams(await ctx.params, ParamsSchema);
    const input = await parseJson(req, SetAgentMcpServerToolsSchema);
    const link = await setAgentMcpServerTools(id, serverId, input);
    return ok(link);
  },
);

export const DELETE = handler<{ id: string; serverId: string }>(
  async (req, ctx) => {
    await requireSession(req);
    const { id, serverId } = parseParams(await ctx.params, ParamsSchema);
    await removeAgentMcpServer(id, serverId);
    return noContent();
  },
);
