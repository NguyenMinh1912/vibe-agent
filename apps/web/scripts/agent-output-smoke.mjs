// Smoke test: launch a fake claude run via host, subscribe to the
// `agent-output` WS, count event chunks + verify the exit chunk lands.
import {
  AgentOutputChunkSchema,
  ServerMessageSchema,
} from "@vibe/host-protocol";
import { WebSocket } from "ws";

const baseUrl = process.env.HOST_SERVICE_URL ?? "http://127.0.0.1:4000";
const token = process.env.HOST_SERVICE_TOKEN ?? "dev-host-token-change-me";
const HEADERS = {
  authorization: `Bearer ${token}`,
  "content-type": "application/json",
};

const sessionId = `smoke-output-${process.pid}`;

console.log("launch");
const launchRes = await fetch(`${baseUrl}/v1/agent/launch`, {
  method: "POST",
  headers: HEADERS,
  body: JSON.stringify({
    sessionId,
    issueKey: "VIBE-1",
    cwd: "/tmp",
    prompt: "hi",
    model: "claude-sonnet",
    mode: "ask",
  }),
});
if (!launchRes.ok) {
  console.error("launch failed:", await launchRes.text());
  process.exit(1);
}
const paths = await launchRes.json();
console.log(`tmuxName: ${paths.tmuxName}`);

console.log("subscribe to agent-output");
const ws = new WebSocket(`${baseUrl.replace(/^http/, "ws")}/v1/stream`, {
  headers: { authorization: `Bearer ${token}` },
});
const events = [];
let exitChunk = null;
let done = false;

await new Promise((resolve, reject) => {
  ws.once("error", reject);
  ws.once("open", () => {
    ws.send(
      JSON.stringify({
        type: "subscribe",
        id: "1",
        kind: "agent-output",
        params: {
          tmuxName: paths.tmuxName,
          ndjsonPath: paths.ndjsonPath,
          errPath: paths.errPath,
          exitPath: paths.exitPath,
          fromOffset: 0,
        },
      }),
    );
  });
  ws.on("message", (raw) => {
    const msg = ServerMessageSchema.parse(JSON.parse(raw.toString("utf8")));
    if (msg.type === "chunk") {
      const chunk = AgentOutputChunkSchema.parse(msg.payload);
      if (chunk.kind === "event") {
        events.push(chunk);
      } else {
        exitChunk = chunk;
      }
    } else if (msg.type === "end") {
      done = true;
      ws.close();
      resolve();
    } else if (msg.type === "error") {
      ws.close();
      reject(new Error(msg.message));
    }
  });
  // Watchdog so a stuck stream doesn't hang forever.
  setTimeout(() => {
    if (!done) {
      ws.close();
      reject(new Error("smoke test timed out (15s)"));
    }
  }, 15_000);
});

console.log(`got ${events.length} event chunks`);
console.log(
  "exit:",
  exitChunk
    ? `code=${exitChunk.exitCode} reason=${exitChunk.reason}`
    : "(missing)",
);
console.log(
  "stderr captured:",
  exitChunk?.stderr === "" ? "empty (ok)" : exitChunk?.stderr,
);

console.log("cleanup");
const cleanupRes = await fetch(`${baseUrl}/v1/agent/cleanup`, {
  method: "POST",
  headers: HEADERS,
  body: JSON.stringify({
    paths: [
      paths.ndjsonPath,
      paths.errPath,
      paths.exitPath,
      paths.scriptPath,
      paths.promptPath,
      paths.mcpConfigPath,
      paths.systemPromptPath,
    ],
  }),
});
console.log("cleanup status:", cleanupRes.status);

if (events.length < 1 || !exitChunk) process.exit(1);
