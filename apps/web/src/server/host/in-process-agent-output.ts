import "server-only";

import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

import type {
  AgentOutputChunk,
  AgentOutputParams,
} from "@vibe/host-protocol";

import { NdjsonStreamParser } from "@/server/sessions/agent/stream-parser";
import { tmuxHasSession } from "@/server/sessions/tmux";

const EXIT_POLL_MS = 500;

/**
 * In-process equivalent of apps/host's `agent-output` WS subscription:
 * tails the NDJSON file from `fromOffset`, yields one `event` chunk per
 * parsed line, polls every 500ms for run completion, and yields a
 * single `exit` chunk before returning.
 *
 * AgentRunner.attachToOutput consumes this when HOST_SERVICE_URL is
 * unset; the HTTP HostClient yields chunks decoded off the WS instead.
 * Same iteration shape either way so the runner doesn't branch.
 */
export async function* inProcessStreamAgentOutput(
  params: AgentOutputParams,
  signal: AbortSignal,
): AsyncGenerator<AgentOutputChunk, void, unknown> {
  const { tmuxName, ndjsonPath, errPath, exitPath, fromOffset } = params;

  const tail = spawn(
    "tail",
    ["-c", `+${fromOffset + 1}`, "-f", ndjsonPath],
    { stdio: ["ignore", "pipe", "pipe"] },
  );
  tail.stdout?.setEncoding("utf8");

  const parser = new NdjsonStreamParser(fromOffset);

  // Buffer chunks coming off the tail + the eventual exit chunk so the
  // generator can yield them in arrival order. `closed` flips when we
  // know no more chunks are coming, unblocking any `await pending`.
  const queue: AgentOutputChunk[] = [];
  const waiters: Array<(c: AgentOutputChunk | null) => void> = [];
  let closed = false;

  function push(chunk: AgentOutputChunk): void {
    if (closed) return;
    const w = waiters.shift();
    if (w) w(chunk);
    else queue.push(chunk);
  }
  function close(): void {
    if (closed) return;
    closed = true;
    while (waiters.length) waiters.shift()!(null);
  }

  tail.stdout?.on("data", (data: string) => {
    for (const line of parser.feed(data)) {
      push({ kind: "event", raw: line.raw, endOffset: line.endOffset });
    }
  });
  tail.on("error", () => close());
  tail.on("exit", () => {
    // tail exiting on its own is not an error; the exit-poll below
    // emits the exit chunk if we haven't already.
  });

  let finalized = false;

  async function finalize(
    exitCode: number | null,
    reason: "sentinel" | "tmux_gone",
  ): Promise<void> {
    if (finalized) return;
    finalized = true;
    clearInterval(timer);
    // Allow tail one tick to flush remaining buffered output before we
    // kill it; otherwise the final assistant message can be lost.
    await new Promise((r) => setTimeout(r, 200));
    try {
      tail.kill("SIGTERM");
    } catch {
      // already exited
    }

    let stderr = "";
    try {
      stderr = await readFile(errPath, "utf8");
    } catch {
      // err file may already be gone or never created
    }
    push({ kind: "exit", exitCode, reason, stderr });
    close();
  }

  let polling = false;
  const timer = setInterval(() => {
    if (polling) return;
    polling = true;
    void (async () => {
      try {
        if (existsSync(exitPath)) {
          let code: number | null = null;
          try {
            const raw = readFileSync(exitPath, "utf8").trim();
            const parsedCode = Number.parseInt(raw, 10);
            code = Number.isFinite(parsedCode) ? parsedCode : null;
          } catch {
            code = null;
          }
          await finalize(code, "sentinel");
          return;
        }
        const stillRunning = await tmuxHasSession(tmuxName);
        if (!stillRunning) {
          await finalize(null, "tmux_gone");
        }
      } finally {
        polling = false;
      }
    })();
  }, EXIT_POLL_MS);

  const onAbort = (): void => {
    clearInterval(timer);
    try {
      tail.kill("SIGTERM");
    } catch {
      // ignore
    }
    close();
  };
  signal.addEventListener("abort", onAbort, { once: true });

  try {
    while (true) {
      if (queue.length > 0) {
        yield queue.shift()!;
        continue;
      }
      if (closed) return;
      const next = await new Promise<AgentOutputChunk | null>((resolve) => {
        waiters.push(resolve);
      });
      if (next === null) return;
      yield next;
    }
  } finally {
    signal.removeEventListener("abort", onAbort);
    clearInterval(timer);
    try {
      tail.kill("SIGTERM");
    } catch {
      // ignore
    }
  }
}
