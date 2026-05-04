// SSE endpoint that streams the tmux pane output for a session.
//
// Wire format: each event is `data: <base64 chunk>\n\n` containing raw
// terminal bytes. A `: ping\n\n` heartbeat is sent every 15 s. The browser
// consumes via EventSource and decodes each chunk before writing to xterm.
//
// We can't use the `handler()` wrapper here because the response shape is a
// stream, not the JSON envelope (see API_ARCHITECTURE.md §10).

import type { NextRequest } from "next/server";

import { fail, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { getHostClient } from "@/server/host";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireSession(req);
    const { id } = parseParams(await ctx.params, IdSchema);
    const stream = await getHostClient().streamSessionOutput(id, req.signal);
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
