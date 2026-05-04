// Demo SSE endpoint that proxies the host's `echo` stream subscription.
// Proves the WS-multiplexed streaming protocol works end to end. Real
// streaming routes (session output, agent events, terminal output) will
// follow this same shape once their host-side handlers exist.

import type { NextRequest } from "next/server";

import { fail, requireSession } from "@/lib/api";
import { subscribeHostStream } from "@/server/host/streaming";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    await requireSession(req);
    const url = new URL(req.url);
    const text = url.searchParams.get("text") ?? "hello";
    const count = Number(url.searchParams.get("count") ?? "5");

    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const send = (line: string): void => {
          try {
            controller.enqueue(encoder.encode(line));
          } catch {
            // Already closed by the client disconnect path below.
          }
        };
        try {
          for await (const msg of subscribeHostStream(
            "echo",
            { text, count },
            req.signal,
          )) {
            if (msg.type === "chunk") {
              send(`data: ${JSON.stringify(msg.payload)}\n\n`);
            } else if (msg.type === "end") {
              send(
                `event: end\ndata: ${JSON.stringify({ reason: msg.reason ?? null })}\n\n`,
              );
              break;
            } else {
              send(
                `event: error\ndata: ${JSON.stringify({ code: msg.code, message: msg.message })}\n\n`,
              );
              break;
            }
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          send(
            `event: error\ndata: ${JSON.stringify({ code: "stream_failed", message })}\n\n`,
          );
        } finally {
          try {
            controller.close();
          } catch {
            // already closed
          }
        }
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
