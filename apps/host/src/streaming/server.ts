import type { IncomingMessage, Server } from "node:http";

import { ClientMessageSchema } from "@vibe/host-protocol";
import { WebSocket, WebSocketServer } from "ws";

import { ConnectionSubscriptions } from "./registry";

const STREAM_PATH = "/v1/stream";

export function attachStreamingServer(opts: {
  server: Server;
  token: string;
}): void {
  const wss = new WebSocketServer({ noServer: true });

  // Manual upgrade handling so we can route by path and reject anything
  // that isn't a properly-authenticated request to /v1/stream. A single
  // node:http server can otherwise host both Hono HTTP routes and WS.
  opts.server.on("upgrade", (req, socket, head) => {
    const url = req.url ?? "";
    if (!url.startsWith(STREAM_PATH)) {
      socket.destroy();
      return;
    }
    if (!isAuthenticated(req, opts.token)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  });

  wss.on("connection", (ws) => {
    const send = (msg: object): void => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify(msg));
    };
    const subs = new ConnectionSubscriptions(send);

    // 30s ping/pong to drop dead clients that didn't send `close`. ws's
    // own pingInterval is per-server; we manage our own to surface the
    // signal to handlers via the connection's lifecycle.
    let alive = true;
    ws.on("pong", () => {
      alive = true;
    });
    const heartbeat = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      ws.ping();
    }, 30_000);

    ws.on("message", (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString("utf8"));
      } catch {
        send({
          type: "error",
          id: "",
          code: "bad_json",
          message: "Message was not valid JSON",
        });
        return;
      }
      const result = ClientMessageSchema.safeParse(parsed);
      if (!result.success) {
        const first = result.error.issues[0];
        send({
          type: "error",
          id: (parsed as { id?: string })?.id ?? "",
          code: "bad_message",
          message: first?.message ?? "Invalid message shape",
        });
        return;
      }
      const msg = result.data;
      if (msg.type === "subscribe") {
        subs.start(msg);
      } else {
        subs.cancel(msg.id);
      }
    });

    ws.on("close", () => {
      clearInterval(heartbeat);
      subs.cancelAll("connection_closed");
    });
  });
}

function isAuthenticated(req: IncomingMessage, token: string): boolean {
  const header = req.headers["authorization"];
  if (typeof header !== "string") return false;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return Boolean(match && match[1] === token);
}
