import type { NextRequest } from "next/server";
import { z } from "zod";

import { ApiError, fail, parseParams, requireSession } from "@/lib/api";
import { findRunById, findStepRun } from "@/server/ci-cd";
import { getHostClient } from "@/server/host";

const ParamsSchema = z.object({
  id: z.string().uuid(),
  stepRunId: z.string().uuid(),
});

// Plain handler (not wrapped in `handler()`) because we need to return a
// raw `Response` carrying the SSE stream, not a `NextResponse<json>`.
// Errors that escape before the stream opens are funneled through
// `fail()` so the wire envelope stays consistent.
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string; stepRunId: string }> },
): Promise<Response> {
  try {
    await requireSession(req);
    const { id, stepRunId } = parseParams(await ctx.params, ParamsSchema);

    const run = await findRunById(id);
    if (!run) throw ApiError.notFound("Run not found");
    const stepRun = await findStepRun(id, stepRunId);
    if (!stepRun) throw ApiError.notFound("Step not found");

    const logPath = stepRun.logPath;
    if (!logPath) {
      return new Response("", {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        },
      });
    }

    const host = getHostClient();
    const stream = await host.streamCiCdStep(stepRunId, logPath, req.signal);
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
