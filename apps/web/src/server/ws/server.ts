import "server-only";

import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";

import { WebSocket, WebSocketServer, type RawData } from "ws";

import { verifySessionToken } from "@/server/auth/jwt";
import { env } from "@/config/env";
import {
  ClientMessageSchema,
  PROTOCOL_VERSION,
  type ServerMessage,
  type Session,
} from "@/lib/ws/protocol";

import { ConnectionRegistry } from "./registry";

type AttachOpts = {
  path: string;
};

type AttachHandle = {
  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void;
};

const COOKIE_NAME = env.AUTH_SESSION_COOKIE;

export function attachBrowserStream(opts: AttachOpts): AttachHandle {
  const wss = new WebSocketServer({ noServer: true });

  wss.on("connection", (ws: WebSocket, _req: IncomingMessage, session: Session) => {
    const send = (msg: ServerMessage): void => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify(msg));
    };
    const registry = new ConnectionRegistry(send, session);

    send({ type: "ready", protocolVersion: PROTOCOL_VERSION });

    // 15s ping/pong drops dead clients that didn't send `close`. Browser
    // tabs that go to bfcache often pause without sending close — without
    // this, server-side subscriptions linger until the next emit fails.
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
      try {
        ws.ping();
      } catch {
        // ignore — ws will fire close shortly
      }
    }, 15_000);

    ws.on("message", (raw: RawData) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString("utf8"));
      } catch {
        send({
          type: "response",
          id: "",
          ok: false,
          error: { code: "bad_json", message: "Message was not valid JSON" },
        });
        return;
      }
      const result = ClientMessageSchema.safeParse(parsed);
      if (!result.success) {
        const first = result.error.issues[0];
        send({
          type: "response",
          id: (parsed as { id?: string })?.id ?? "",
          ok: false,
          error: {
            code: "bad_message",
            message: first?.message ?? "Invalid message shape",
          },
        });
        return;
      }
      const msg = result.data;
      if (msg.type === "subscribe") {
        registry.startStream(msg);
      } else if (msg.type === "unsubscribe") {
        registry.cancelStream(msg.id);
      } else {
        // request
        void registry.runRequest(msg);
      }
    });

    ws.on("close", () => {
      clearInterval(heartbeat);
      registry.cancelAll();
    });
  });

  return {
    handleUpgrade(req, socket, head) {
      void authenticate(req)
        .then((session) => {
          if (!session) {
            socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
            socket.destroy();
            return;
          }
          wss.handleUpgrade(req, socket, head, (ws) => {
            wss.emit("connection", ws, req, session);
          });
        })
        .catch(() => {
          socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
          socket.destroy();
        });

      void opts; // silence unused — opts.path is consumed by the caller's router
    },
  };
}

async function authenticate(req: IncomingMessage): Promise<Session | null> {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const token = parseCookie(cookieHeader, COOKIE_NAME);
  if (!token) return null;
  const verified = await verifySessionToken(token);
  if (!verified) return null;
  const { payload, expiresAt } = verified;
  if (expiresAt.getTime() < Date.now()) return null;
  return {
    user: { id: payload.sub, email: payload.email, role: payload.role },
    expiresAt,
  };
}

function parseCookie(header: string, name: string): string | null {
  for (const part of header.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}
