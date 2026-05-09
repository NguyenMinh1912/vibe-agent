// Smoke test: bootstrap a tmux session via host, type a command into it,
// subscribe to the output stream, and verify chunks arrive over the WS.
import { ServerMessageSchema } from "@vibe/host-protocol";
import { WebSocket } from "ws";

const baseUrl = process.env.HOST_SERVICE_URL ?? "http://127.0.0.1:4000";
const token = process.env.HOST_SERVICE_TOKEN ?? "dev-host-token-change-me";
const HEADERS = {
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
};

const name = `vibe-smoke-${process.pid}`;
const outputPath = `/tmp/${name}.log`;

async function call(path, body) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: HEADERS,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`${path} -> ${res.status}: ${await res.text()}`);
  }
  return res.json();
}

console.log("bootstrap");
await call("/v1/tmux/bootstrap", {
  name,
  cwd: "/tmp",
  command: 'exec "${SHELL:-bash}"',
  initialPrompt: "",
  outputPath,
});

console.log("subscribe to terminal-output");
const wsUrl = baseUrl.replace(/^http/, "ws") + "/v1/stream";
const ws = new WebSocket(wsUrl, {
  headers: { authorization: `Bearer ${token}` },
});
const chunks = [];
await new Promise((resolve) => ws.once("open", resolve));
ws.send(
  JSON.stringify({
    type: "subscribe",
    id: "1",
    kind: "terminal-output",
    params: { name, outputPath },
  }),
);
ws.on("message", (raw) => {
  const msg = ServerMessageSchema.parse(JSON.parse(raw.toString("utf8")));
  if (msg.type === "chunk") chunks.push(msg.payload);
});

// Give tmux a moment to draw the prompt, then send a known string.
await new Promise((r) => setTimeout(r, 500));
console.log("send-keys: 'echo HELLO_FROM_HOST' + Enter");
await call("/v1/tmux/send-keys", {
  name,
  data: "echo HELLO_FROM_HOST",
  raw: false,
});
await call("/v1/tmux/send-keys", { name, data: "Enter", raw: true });

// Wait for chunks to land in the log file via tail-f.
await new Promise((r) => setTimeout(r, 1500));

console.log(`got ${chunks.length} stream chunks`);
const decoded = chunks
  .map((c) => Buffer.from(c, "base64").toString("utf8"))
  .join("");
const found = decoded.includes("HELLO_FROM_HOST");
console.log("output contains 'HELLO_FROM_HOST':", found);

ws.send(JSON.stringify({ type: "unsubscribe", id: "1" }));
ws.close();

console.log("kill-session");
await call("/v1/tmux/kill-session", { name });

if (!found) process.exit(1);
