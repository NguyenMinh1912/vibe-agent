import { spawn } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { rotateIfNeeded } from "./log-rotation";
import {
  getWebStatus as readPidStatus,
  isGroupAlive,
  signalGroup,
} from "./web-runner";

export type HostStartOpts = {
  /** Node binary to run cli.js with (process.execPath — the bundled Node in a release). */
  nodePath: string;
  /** Absolute path to the cli.js that owns the `host` subcommand. */
  cliPath: string;
  /** Per-host API key minted for the local host (secrets.env VIBE_HOST_KEY). */
  hostKey: string;
  /** Base URL the host dials for the agent-link WS + outbox POSTs. */
  webUrl: string;
  /** Absolute path to the host's SQLite store. */
  dbPath: string;
  pidFile: string;
  logFile: string;
};

export type HostStatus =
  | { running: true; pid: number }
  | { running: false; pid: number | null };

/**
 * Spawn the paired host agent (`cli.js host`) in the background,
 * detached from the installer process so it survives the installer's
 * exit — same lifecycle contract as {@link startWebApp}. The host key
 * and friends are passed through the environment (never as argv) so the
 * key never shows up in `ps`.
 *
 * Returns the daemon pid. Readiness (the WS `connected` handshake) is
 * observed separately by polling the `hosts` row — the daemon is a
 * long-lived process, so we can't wait on its exit.
 */
export async function startHostAgent(opts: HostStartOpts): Promise<number> {
  await mkdir(dirname(opts.pidFile), { recursive: true });
  await mkdir(dirname(opts.logFile), { recursive: true });

  const existing = await getHostStatus(opts.pidFile);
  if (existing.running) {
    throw new Error(
      `host agent already running (pid ${existing.pid}) — stop it before starting again`,
    );
  }

  await rotateIfNeeded({ file: opts.logFile });
  const logFd = openSync(opts.logFile, "a");
  try {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      VIBE_HOST_KEY: opts.hostKey,
      VIBE_WEB_URL: opts.webUrl,
      HOST_DB_PATH: opts.dbPath,
      NODE_ENV: "production",
    };
    const child = spawn(opts.nodePath, [opts.cliPath, "host"], {
      env,
      detached: true,
      stdio: ["ignore", logFd, logFd],
    });
    if (!child.pid) {
      throw new Error("failed to spawn host agent process");
    }
    child.unref();
    await writeFile(opts.pidFile, String(child.pid), "utf8");
    return child.pid;
  } finally {
    try {
      (await import("node:fs")).closeSync(logFd);
    } catch {
      // best-effort
    }
  }
}

export async function stopHostAgent(opts: {
  pidFile: string;
  timeoutMs?: number;
  onProgress?: (msg: string) => void;
}): Promise<void> {
  const onProgress = opts.onProgress ?? (() => undefined);
  const status = await getHostStatus(opts.pidFile);
  if (!status.running) {
    onProgress("host agent not running");
    if (status.pid !== null && existsSync(opts.pidFile)) {
      signalGroup(status.pid, "SIGKILL");
      await unlink(opts.pidFile).catch(() => undefined);
    }
    return;
  }
  // Detached spawn ⇒ pid is also the process-group leader; signal the
  // group so any children die with it (mirrors stopWebApp).
  const pid = status.pid;
  onProgress(`SIGTERM -> pgid ${pid}`);
  if (!signalGroup(pid, "SIGTERM")) {
    await unlink(opts.pidFile).catch(() => undefined);
    return;
  }

  const deadline = Date.now() + (opts.timeoutMs ?? 10_000);
  while (Date.now() < deadline) {
    if (!isGroupAlive(pid)) {
      await unlink(opts.pidFile).catch(() => undefined);
      return;
    }
    await delay(200);
  }
  onProgress("SIGTERM ignored — sending SIGKILL");
  signalGroup(pid, "SIGKILL");
  await unlink(opts.pidFile).catch(() => undefined);
}

/**
 * Read the host daemon's liveness from its pid file. Pure pid-file +
 * `kill -0` probe — reuses the web runner's reader since it carries no
 * web-specific behaviour.
 */
export async function getHostStatus(pidFile: string): Promise<HostStatus> {
  return readPidStatus(pidFile);
}
