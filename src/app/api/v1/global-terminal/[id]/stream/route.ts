// SSE endpoint that streams a global terminal's tmux pane output. Wire format
// matches /api/v1/sessions/[id]/stream — `data: <base64>\n\n` frames with a
// `: ping\n\n` heartbeat every 15 s. Streaming responses can't go through the
// JSON `handler()` wrapper (see API_ARCHITECTURE.md §10).

import type { NextRequest } from "next/server";

import { fail, parseParams, requireSession } from "@/lib/api";
import { GlobalTerminalIdParamsSchema } from "@/lib/validations/global-terminal-schema";
import { streamGlobalTerminalOutput } from "@/server/terminal";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession(req);
    const { id } = parseParams(await ctx.params, GlobalTerminalIdParamsSchema);
    const stream = await streamGlobalTerminalOutput(
      id,
      session.user.id,
      req.signal,
    );
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (err) {
    return fail(err);
  }
}
