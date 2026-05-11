// Load .env FIRST so anything imported below that reads `process.env` at
// module-init time (e.g. @/config/env, which validates eagerly) sees the
// real values. tsx doesn't auto-load .env the way `next dev` does, and
// `app.prepare()` only populates env later — so without this, things like
// AUTH_SECRET stay undefined and every WS upgrade silently 401s because
// JWT verification can't load its key.
import "dotenv/config";

// Next.js sets globalThis.AsyncLocalStorage in this module — RSC internals
// throw FakeAsyncLocalStorage errors otherwise. The official `next` CLI
// pulls it in before any other module, but a custom-server entry like ours
// has to import it explicitly.
import "next/dist/server/node-environment-baseline.js";

import { createServer, type IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { parse } from "node:url";

import next from "next";

import {
  attachHostAgentServer,
  registerHostAgentShutdownHook,
} from "@/server/host-agent/server";
import { attachBrowserStream } from "@/server/ws/server";
// Eagerly wire the cross-cutting notification listener at boot. Without
// this, the listener would only start after some other module first
// imported `@/server/notifications`, leaving a window where comment /
// session events fire with no notification consumer attached.
import "@/server/notifications/listeners";

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOST ?? "0.0.0.0";

const _pFlag = process.argv.indexOf("-p");
const port =
  _pFlag !== -1 && process.argv[_pFlag + 1]
    ? Number.parseInt(process.argv[_pFlag + 1], 10)
    : Number.parseInt(process.env.PORT ?? "3000", 10);

const STREAM_PATH = "/api/v1/ws";
const HOST_AGENT_PATH = "/api/v1/host-agent/socket";

async function main(): Promise<void> {
  const app = next({ dev, hostname, port });
  const handle = app.getRequestHandler();

  await app.prepare();

  const server = createServer((req, res) => {
    void handle(req, res, parse(req.url ?? "", true));
  });

  const browserStream = attachBrowserStream({ path: STREAM_PATH });
  const hostAgentStream = attachHostAgentServer({ path: HOST_AGENT_PATH });
  registerHostAgentShutdownHook();

  // Next.js auto-attaches its own `upgrade` listener on first request to
  // drive HMR. We can't simply add our own listener too: once our listener
  // consumes the socket via wss.handleUpgrade(), Next.js's listener still
  // runs next and tries to handleUpgrade an already-upgraded socket — which
  // can crash or silently corrupt our WebSocket. Override `emit('upgrade')`
  // so the dispatch happens *before* any listener runs and only one path
  // wins per request.
  const originalEmit = server.emit.bind(server);
  type ServerEmit = typeof server.emit;
  const dispatchingEmit: ServerEmit = function (this: typeof server, event, ...args) {
    if (event === "upgrade") {
      const [req, socket, head] = args as [IncomingMessage, Duplex, Buffer];
      const { pathname } = parse(req.url ?? "");
      if (pathname === STREAM_PATH) {
        browserStream.handleUpgrade(req, socket, head);
        return true;
      }
      if (pathname === HOST_AGENT_PATH) {
        hostAgentStream.handleUpgrade(req, socket, head);
        return true;
      }
    }
    return (originalEmit as (...a: unknown[]) => boolean)(event, ...args);
  } as ServerEmit;
  server.emit = dispatchingEmit;

  server.listen(port, hostname, () => {
    console.log(
      `> Ready on http://${hostname}:${port}  (browser stream at ${STREAM_PATH}, host-agent at ${HOST_AGENT_PATH})`,
    );
  });
}

void main();
