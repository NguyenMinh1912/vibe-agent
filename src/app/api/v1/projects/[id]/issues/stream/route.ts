// SSE endpoint that streams issue lifecycle events for a project.
//
// Wire format: each event is a JSON object pushed as `data: <json>\n\n`.
// The project issues list subscribes on mount; the server pushes
// issue.created / issue.updated / issue.deleted events as they happen.
// A `: ping\n\n` heartbeat keeps the connection open.

import type { NextRequest } from "next/server";

import { ApiError, fail, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { type IssueEvent, subscribeProjectIssues } from "@/server/issues";
import { findProjectById } from "@/server/projects/project.repository";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireSession(req);
    const { id } = parseParams(await ctx.params, IdSchema);
    const project = await findProjectById(id);
    if (!project) throw ApiError.notFound("Project not found");

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        let closed = false;
        const close = () => {
          if (closed) return;
          closed = true;
          try {
            controller.close();
          } catch {
            // already closed
          }
        };

        const send = (e: IssueEvent) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(e)}\n\n`),
            );
          } catch {
            close();
          }
        };

        const unsubscribe = subscribeProjectIssues(id, send);

        const heartbeat = setInterval(() => {
          if (closed) return;
          try {
            controller.enqueue(encoder.encode(`: ping\n\n`));
          } catch {
            close();
          }
        }, 15_000);

        req.signal.addEventListener("abort", () => {
          clearInterval(heartbeat);
          unsubscribe();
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
