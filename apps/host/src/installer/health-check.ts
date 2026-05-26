import { existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { request } from "node:http";
import { setTimeout as delay } from "node:timers/promises";

/**
 * Polls `http://127.0.0.1:port/` until *any* HTTP response is received
 * (success or otherwise — we want "the server picked up the TCP
 * connection and answered with HTTP", not just "a port is open"). On
 * timeout we read the last `logTailLines` of `logFile` and embed them
 * in the error so the operator gets the actual failure reason instead
 * of a generic timeout.
 */
export async function waitForWebReady(opts: {
  port: number;
  host?: string;
  /** Path to GET; "/" is fine for Next.js. */
  path?: string;
  timeoutMs?: number;
  /** Time between probes while waiting. */
  intervalMs?: number;
  /** Tail length surfaced on timeout. */
  logTailLines?: number;
  logFile?: string;
  /** Process the supervisor spawned; if it dies, we abort early. */
  pidToWatch?: number;
}): Promise<void> {
  const host = opts.host ?? "127.0.0.1";
  const path = opts.path ?? "/";
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const intervalMs = opts.intervalMs ?? 500;
  const deadline = Date.now() + timeoutMs;

  let lastError: string | null = null;
  while (Date.now() < deadline) {
    if (opts.pidToWatch !== undefined && !isAlive(opts.pidToWatch)) {
      throw await buildFailure({
        reason: `web app process (pid ${opts.pidToWatch}) exited before becoming ready`,
        logFile: opts.logFile,
        lines: opts.logTailLines ?? 20,
      });
    }

    const result = await probeOnce({ host, port: opts.port, path });
    if (result.kind === "ok") return;
    lastError = result.error;
    await delay(intervalMs);
  }

  throw await buildFailure({
    reason:
      `web app did not respond on http://${host}:${opts.port}${path} within ` +
      `${Math.round(timeoutMs / 1000)}s (last error: ${lastError ?? "unknown"})`,
    logFile: opts.logFile,
    lines: opts.logTailLines ?? 20,
  });
}

type ProbeResult = { kind: "ok" } | { kind: "fail"; error: string };

async function probeOnce(opts: {
  host: string;
  port: number;
  path: string;
}): Promise<ProbeResult> {
  return new Promise<ProbeResult>((resolveProbe) => {
    const req = request(
      {
        host: opts.host,
        port: opts.port,
        path: opts.path,
        method: "GET",
        timeout: 2_000,
      },
      (res) => {
        // Drain so the socket can close cleanly.
        res.resume();
        resolveProbe({ kind: "ok" });
      },
    );
    req.once("error", (err) => {
      resolveProbe({ kind: "fail", error: (err as Error).message });
    });
    req.once("timeout", () => {
      req.destroy(new Error("probe timeout"));
    });
    req.end();
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EPERM") return true;
    return false;
  }
}

async function buildFailure(opts: {
  reason: string;
  logFile?: string;
  lines: number;
}): Promise<Error> {
  let tail = "";
  if (opts.logFile && existsSync(opts.logFile)) {
    tail = await tailFile(opts.logFile, opts.lines);
  }
  const message = tail
    ? `${opts.reason}\n  Last ${opts.lines} log lines from ${opts.logFile}:\n${indent(tail)}`
    : opts.reason;
  return new Error(message);
}

async function tailFile(file: string, lines: number): Promise<string> {
  const fh = await open(file, "r");
  try {
    const size = (await fh.stat()).size;
    if (size === 0) return "";
    const CHUNK = 16 * 1024;
    const buffers: Buffer[] = [];
    let position = size;
    let newlines = 0;
    while (position > 0 && newlines <= lines) {
      const readSize = Math.min(CHUNK, position);
      position -= readSize;
      const buf = Buffer.alloc(readSize);
      await fh.read(buf, 0, readSize, position);
      buffers.unshift(buf);
      for (const byte of buf) if (byte === 0x0a) newlines++;
    }
    const all = Buffer.concat(buffers).toString("utf8");
    const split = all.split("\n");
    return split.slice(Math.max(0, split.length - lines - 1)).join("\n");
  } finally {
    await fh.close();
  }
}

function indent(text: string): string {
  return text
    .split("\n")
    .map((l) => (l.length > 0 ? `    ${l}` : l))
    .join("\n");
}
