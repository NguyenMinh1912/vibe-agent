import { serve } from "@hono/node-server";
import { PROTOCOL_VERSION } from "@vibe/host-protocol";
import { Hono } from "hono";

import { bearerAuth } from "./auth";

const SERVICE_NAME = "@vibe/host";

const token = process.env.HOST_SERVICE_TOKEN;
if (!token) {
  console.error(
    "[host] refusing to start: HOST_SERVICE_TOKEN must be set " +
      "(it's the shared secret the web app uses to call this service)",
  );
  process.exit(1);
}

const app = new Hono();

// Public liveness probe. Outside the auth middleware so orchestrators
// don't need the token.
app.get("/health", (c) =>
  c.json({ ok: true as const, version: PROTOCOL_VERSION, name: SERVICE_NAME }),
);

app.use("*", bearerAuth(token));

// All authenticated endpoints live under /v1 so we have room to evolve.
const v1 = new Hono();

// Same payload as /health, but behind auth — this is what the web's
// HostClient calls. Two paths exist on purpose: liveness vs. functional check.
v1.get("/health", (c) =>
  c.json({ ok: true as const, version: PROTOCOL_VERSION, name: SERVICE_NAME }),
);

// Empty for now. Phase 5 wires this to the real run registry once the
// agent runtime moves into this service.
v1.get("/sessions/running", (c) => c.json([]));

app.route("/v1", v1);

const port = Number(process.env.PORT ?? 4000);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(
    `[host] listening on http://127.0.0.1:${info.port} ` +
      `(protocol ${PROTOCOL_VERSION})`,
  );
});
