import { serve } from "@hono/node-server";
import { Hono } from "hono";

const PROTOCOL_VERSION = "0.0.0";

const app = new Hono();

app.get("/health", (c) =>
  c.json({ ok: true, version: PROTOCOL_VERSION, name: "@vibe/host" }),
);

const port = Number(process.env.PORT ?? 4000);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[host] listening on http://127.0.0.1:${info.port}`);
});
