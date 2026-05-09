import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";

import { AgentOutputParamsSchema } from "@vibe/host-protocol";

import { NdjsonStreamParser } from "../agent/stream-parser";
import { tmuxHasSession } from "../tmux";

import type { StreamHandler } from "./registry";

const EXIT_POLL_MS = 500;

/**
 * Streams a headless agent run's output to the web side. Tails the
 * NDJSON file from `fromOffset`, emits one `event` chunk per parsed
 * line, polls every 500ms for run completion (exit-sentinel file or
 * tmux session vanishing), and emits a single `exit` chunk before
 * ending the subscription.
 *
 * Mirrors what AgentRunner.attachToOutput used to do in-process; only
 * the persistence + finalize logic stays on the web side.
 */
export const agentOutputStream: StreamHandler = async (rawParams, emitter) => {
  const parsed = AgentOutputParamsSchema.safeParse(rawParams);
  if (!parsed.success) {
    emitter.error(
      "bad_params",
      parsed.error.issues[0]?.message ?? "Invalid agent-output params",
    );
    return;
  }
  const { tmuxName, ndjsonPath, errPath, exitPath, fromOffset } = parsed.data;

  // tail's `-c +N` is 1-indexed: +1 means "start at the first byte",
  // +(offset+1) means "skip the first <offset> bytes already consumed".
  const tail = spawn(
    "tail",
    ["-c", `+${fromOffset + 1}`, "-f", ndjsonPath],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const parser = new NdjsonStreamParser(fromOffset);

  tail.stdout?.setEncoding("utf8");
  tail.stdout?.on("data", (chunk: string) => {
    for (const line of parser.feed(chunk)) {
      emitter.emit({
        kind: "event",
        raw: line.raw,
        endOffset: line.endOffset,
      });
    }
  });

  let finalized = false;
  let polling = false;

  const finalize = async (
    exitCode: number | null,
    reason: "sentinel" | "tmux_gone",
  ) => {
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

    emitter.emit({ kind: "exit", exitCode, reason, stderr });
    emitter.end("agent_exited");
  };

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
        // Fallback: tmux died without writing the exit sentinel —
        // typical for cancel (kill-session SIGKILL) or a tmux crash.
        const stillRunning = await tmuxHasSession(tmuxName);
        if (!stillRunning) {
          await finalize(null, "tmux_gone");
        }
      } finally {
        polling = false;
      }
    })();
  }, EXIT_POLL_MS);

  emitter.signal.addEventListener("abort", () => {
    clearInterval(timer);
    try {
      tail.kill("SIGTERM");
    } catch {
      // ignore
    }
  });

  tail.on("error", (err) => {
    if (finalized) return;
    emitter.error("tail_failed", err.message);
  });
};
