// SSE endpoint that streams headless-agent events for a session.
//
// Wire format: each event is a JSON object pushed as `data: <json>\n\n`.
// On connect, the server replays all stored events for the session in
// order, then streams new ones live as they arrive from the spawned
// claude CLI process. A `: ping\n\n` heartbeat keeps the connection open.
//
// We can't use the `handler()` wrapper here because the response is a
// stream, not the JSON envelope (see API_ARCHITECTURE.md §10).

import type { NextRequest } from "next/server";

import { fail, parseParams, requireSession } from "@/lib/api";
import { IdSchema } from "@/lib/validations/common";
import type { AgentEventDTO } from "@/lib/validations/session-schema";
import { getHostClient } from "@/server/host";
import { getSessionById } from "@/server/sessions";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: { params: Promise<{ id: string }> },
) {
  try {
    await requireSession(req);
    const { id } = parseParams(await ctx.params, IdSchema);
    const host = getHostClient();
    const history = await host.getAgentHistory(id);
    const session = await getSessionById(id);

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

        const send = (e: AgentEventDTO) => {
          if (closed) return;
          try {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(e)}\n\n`),
            );
          } catch {
            close();
          }
        };

        for (const e of history) send(e);

        // After replay, tell the client the current run state. The synthetic
        // run_status events emitted on run completion aren't persisted
        // (seq=-1), so without this a reconnect after a page reload would
        // leave the UI thinking the agent is idle — hiding the Stop button
        // and re-enabling the input while the agent is still running.
        const liveStatus = host.isAgentRunning(id) ? "running" : session.agentRunStatus;
        send({
          id: `run-status-init-${Date.now()}`,
          seq: -1,
          event: {
            type: "run_status",
            status: liveStatus,
            exitCode: null,
          },
          createdAt: new Date().toISOString(),
        });

        let lastSeq = history.length > 0 ? history[history.length - 1].seq : -1;
        const unsubscribe = host.subscribeAgent(id, (e) => {
          // Skip events the client already received in the replay; allow
          // synthetic events with seq < 0 (e.g. run_status) through.
          if (e.seq >= 0 && e.seq <= lastSeq) return;
          if (e.seq > lastSeq) lastSeq = e.seq;
          send(e);
        });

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
