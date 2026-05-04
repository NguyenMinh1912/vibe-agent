// Smoke test: round-trip through the host service using the same wire
// format the HTTP HostClient uses. Skips the full in-process delegation
// chain because that path imports `server-only` (Next.js-only).
//
// Usage:
//   pnpm host:dev                                    # in another terminal
//   pnpm --filter @vibe/web exec node scripts/host-client-smoke.mjs
import {
  BrowseFolderResponseSchema,
  HealthResponseSchema,
  ListRunningSessionsResponseSchema,
  PROTOCOL_VERSION,
  SearchProjectFilesResponseSchema,
  ServerMessageSchema,
} from "@vibe/host-protocol";
import { WebSocket } from "ws";

const baseUrl = process.env.HOST_SERVICE_URL ?? "http://127.0.0.1:4000";
const token = process.env.HOST_SERVICE_TOKEN ?? "dev-host-token-change-me";

async function call(method, path, schema, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "x-host-protocol-version": PROTOCOL_VERSION,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${path} -> ${res.status}`);
  return schema.parse(await res.json());
}

console.log("health   ", await call("GET", "/v1/health", HealthResponseSchema));
console.log(
  "running  ",
  await call("GET", "/v1/sessions/running", ListRunningSessionsResponseSchema),
);

const browse = await call(
  "GET",
  `/v1/filesystem/browse?path=${encodeURIComponent(process.cwd())}`,
  BrowseFolderResponseSchema,
);
console.log(
  "browse   ",
  `${browse.path} (${browse.entries.length} dir entries, parent=${browse.parent})`,
);

const search = await call(
  "POST",
  "/v1/filesystem/search",
  SearchProjectFilesResponseSchema,
  { repoPath: process.cwd(), query: "protocol", limit: 3 },
);
console.log(
  "search   ",
  `${search.length} hits:`,
  search.map((f) => f.path),
);

// ---- WS streaming: subscribe to the demo "echo" kind ----------------
const wsUrl = baseUrl.replace(/^http/, "ws") + "/v1/stream";
await new Promise((resolve, reject) => {
  const ws = new WebSocket(wsUrl, {
    headers: { authorization: `Bearer ${token}` },
  });
  ws.on("error", reject);
  ws.on("open", () => {
    ws.send(
      JSON.stringify({
        type: "subscribe",
        id: "1",
        kind: "echo",
        params: { text: "hi", count: 3, intervalMs: 100 },
      }),
    );
  });
  ws.on("message", (raw) => {
    const msg = ServerMessageSchema.parse(JSON.parse(raw.toString("utf8")));
    if (msg.type === "chunk") {
      console.log("stream   ", "chunk:", msg.payload);
    } else if (msg.type === "end") {
      console.log("stream   ", `end (reason=${msg.reason ?? "n/a"})`);
      ws.close();
      resolve();
    } else {
      console.log("stream   ", "error:", msg);
      ws.close();
      reject(new Error(msg.message));
    }
  });
});
