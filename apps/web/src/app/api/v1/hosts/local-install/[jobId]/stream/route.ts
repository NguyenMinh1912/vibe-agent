import type { NextRequest } from "next/server";
import { z } from "zod";

import { ApiError, fail, parseParams, requireSession } from "@/lib/api";
import { findAccessibleHost } from "@/server/hosts/host.repository";
import { getLocalInstallManager } from "@/server/install";

const ParamsSchema = z.object({
  jobId: z.string().uuid(),
});

const encoder = new TextEncoder();

function sseFrame(event: string, data: unknown): Uint8Array {
  return encoder.encode(
    `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`,
  );
}

/**
 * SSE feed of an install job's progress. Replays any DB-persisted log
 * lines first so the wizard sees the full history even after a
 * reconnect, then attaches a live subscriber until the job reaches a
 * terminal state (or the client disconnects).
 */
export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ jobId: string }> },
): Promise<Response> {
  try {
    const session = await requireSession(req);
    const { jobId } = parseParams(await ctx.params, ParamsSchema);

    const manager = getLocalInstallManager();
    const job = await manager.getJob(jobId);
    if (!job) throw ApiError.notFound("Install job not found");

    const host = await findAccessibleHost(session.user.id, job.hostId);
    if (!host) throw ApiError.notFound("Install job not found");

    const stream = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {
            // Already closed by the consumer — fine.
          }
        };

        const sub = await manager.subscribe(jobId, (event) => {
          if (closed) return;
          try {
            controller.enqueue(sseFrame(event.type, event));
          } catch {
            close();
            return;
          }
          if (event.type === "status" && isTerminal(event.status)) {
            // Drain in a microtask so the final frame flushes before
            // the stream closes — some browsers race the close.
            queueMicrotask(close);
          }
        });

        if (!sub) {
          controller.enqueue(
            sseFrame("error", { message: "Install job not found" }),
          );
          close();
          return;
        }

        req.signal.addEventListener("abort", () => {
          sub.unsubscribe();
          close();
        });
      },
    });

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

function isTerminal(status: string): boolean {
  return status === "succeeded" || status === "failed" || status === "cancelled";
}
