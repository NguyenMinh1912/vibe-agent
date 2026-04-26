// SSE endpoint that streams comment events for an issue.
//
// Wire format: each event is a JSON object pushed as `data: <json>\n\n`.
// The CommentsSection subscribes on mount; the server pushes
// comment.created / comment.updated / comment.deleted events as they
// happen, including agent-authored comments produced when an agent run
// finishes. A `: ping\n\n` heartbeat keeps the connection open.

import type { NextRequest } from "next/server";

import { ApiError, fail, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import { subscribeIssueComments, type CommentEvent } from "@/server/comments";
import { findIssueById } from "@/server/issues/issue.repository";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireSession(req);
    const { id } = parseParams(await ctx.params, IdSchema);
    const issue = await findIssueById(id);
    if (!issue) throw ApiError.notFound("Issue not found");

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

        const send = (e: CommentEvent) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(e)}\n\n`),
            );
          } catch {
            close();
          }
        };

        const unsubscribe = subscribeIssueComments(id, send);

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
