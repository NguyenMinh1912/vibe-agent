import { spawn } from "node:child_process";
import { existsSync, openSync } from "node:fs";
import { readFile, writeFile, unlink, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type { WebLocation } from "./web-locator";
import { rotateIfNeeded } from "./log-rotation";
import { waitForWebReady } from "./health-check";

export type WebStartOpts = {
  web: WebLocation;
  port: number;
  databaseUrl: string;
  authSecret: string;
  mcpSecretKey: string;
  pidFile: string;
  logFile: string;
  /** Extra env merged on top of process.env + the required vars. */
  extraEnv?: Record<string, string>;
  /** Skip the post-spawn HTTP health check (useful in CI). */
  skipHealthCheck?: boolean;
  /** How long to wait for HTTP readiness before failing. Defaults to 60s. */
  healthTimeoutMs?: number;
};

export type WebStatus =
  | { running: true; pid: number }
  | { running: false; pid: number | null };

/**
 * Spawns the Next.js web app in the background, detached from the
 * installer process. Survives the installer's exit (intentional —
 * `vibe-agent install` should leave the stack running like `vibe-agent
 * start` does).
 *
 * Implementation choice: in workspace mode we shell out to
 * `pnpm --filter @vibe/web start`. That's exactly what a contributor
 * would type by hand, so behaviour matches dev expectations. In release
 * mode (not yet wired) we'd exec `node server.js` directly out of the
 * unpacked bundle.
 */
export async function startWebApp(opts: WebStartOpts): Promise<number> {
  await mkdir(dirname(opts.pidFile), { recursive: true });
  await mkdir(dirname(opts.logFile), { recursive: true });

  const existing = await getWebStatus(opts.pidFile);
  if (existing.running) {
    throw new Error(
      `web app already running (pid ${existing.pid}) — stop it before starting again`,
    );
  }

  await rotateIfNeeded({ file: opts.logFile });
  const logFd = openSync(opts.logFile, "a");
  try {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      ...opts.extraEnv,
      DATABASE_URL: opts.databaseUrl,
      AUTH_SECRET: opts.authSecret,
      MCP_SECRET_KEY: opts.mcpSecretKey,
      PORT: String(opts.port),
      NODE_ENV: "production",
    };

    const { cmd, args, cwd } = buildSpawn(opts.web);
    const child = spawn(cmd, args, {
      cwd,
      env,
      detached: true,
      stdio: ["ignore", logFd, logFd],
    });
    if (!child.pid) {
      throw new Error("failed to spawn web app process");
    }
    child.unref();
    await writeFile(opts.pidFile, String(child.pid), "utf8");

    if (!opts.skipHealthCheck) {
      try {
        await waitForWebReady({
          port: opts.port,
          timeoutMs: opts.healthTimeoutMs,
          logFile: opts.logFile,
          pidToWatch: child.pid,
        });
      } catch (err) {
        // The supervisor process is in a known-failed state. Clean up
        // the pid file so subsequent `start` / `status` don't think
        // there's still a healthy child.
        await unlink(opts.pidFile).catch(() => undefined);
        throw err;
      }
    }
    return child.pid;
  } finally {
    // The child inherits the fd; we close our copy.
    try {
      (await import("node:fs")).closeSync(logFd);
    } catch {
      // best-effort
    }
  }
}

function buildSpawn(web: WebLocation): {
  cmd: string;
  args: string[];
  cwd: string;
} {
  if (web.mode === "workspace") {
    if (!web.workspaceRoot) {
      throw new Error("workspace mode without a workspace root — bug");
    }
    return {
      cmd: "pnpm",
      args: ["--filter", "@vibe/web", "start"],
      cwd: web.workspaceRoot,
    };
  }
  // Release mode: run under the same Node that's executing this CLI. In a
  // release install that's the bundled `runtime/bin/node` (the launcher and
  // installer invoke cli.js with it), so the web app never depends on the
  // user's PATH `node`. start-prod.mjs re-spawns with `process.execPath`,
  // carrying the bundled Node through to the Next.js server.
  return {
    cmd: process.execPath,
    args: ["scripts/start-prod.mjs"],
    cwd: web.appDir,
  };
}

export async function stopWebApp(opts: {
  pidFile: string;
  timeoutMs?: number;
  onProgress?: (msg: string) => void;
}): Promise<void> {
  const onProgress = opts.onProgress ?? (() => undefined);
  const status = await getWebStatus(opts.pidFile);
  if (!status.running) {
    onProgress(`web app not running`);
    if (status.pid !== null && existsSync(opts.pidFile)) {
      // Best-effort: an old pid file may still point at a defunct
      // pnpm whose `next start` child outlived it (the bug fixed in
      // VIBE-240). Try to clean up any group members that share the
      // recorded pgid before we drop the file.
      signalGroup(status.pid, "SIGKILL");
      await unlink(opts.pidFile).catch(() => undefined);
    }
    return;
  }
  const pid = status.pid;
  // `startWebApp` spawns with detached:true, so `pid` is also the
  // process group leader. Signalling the negative pid reaches every
  // descendant (pnpm + `next start` node child) — sending it to the
  // bare pid only killed pnpm and left the actual Next.js server
  // running, which is why `vibe stop` / `vibe uninstall` looked like
  // no-ops.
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
  onProgress(`SIGTERM ignored — sending SIGKILL`);
  signalGroup(pid, "SIGKILL");
  await unlink(opts.pidFile).catch(() => undefined);
}

/**
 * Send `signal` to the process group whose PGID equals `pgid`. Returns
 * false if the group is already gone. Falls back to signalling the
 * lone pid if the kernel rejects the group form (e.g. the leader is
 * gone but children remain — process.kill(-pgid) returns ESRCH then).
 */
export function signalGroup(pgid: number, signal: NodeJS.Signals): boolean {
  try {
    process.kill(-pgid, signal);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ESRCH") {
      // The leader is dead. Try to reach any survivors by their pid
      // directly — most of the time there are none, but if the user
      // hit Ctrl-C on pnpm earlier we don't want to leak `next start`.
      try {
        process.kill(pgid, signal);
        return true;
      } catch {
        return false;
      }
    }
    if (code === "EPERM") {
      // Group exists but we can't signal it; treat as alive so the
      // caller doesn't silently claim success.
      return true;
    }
    throw err;
  }
}

export function isGroupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EPERM") return true;
    return false;
  }
}

export async function getWebStatus(pidFile: string): Promise<WebStatus> {
  if (!existsSync(pidFile)) return { running: false, pid: null };
  const raw = (await readFile(pidFile, "utf8")).trim();
  const pid = Number.parseInt(raw, 10);
  if (!Number.isFinite(pid) || pid <= 0) return { running: false, pid: null };
  return { running: isProcessAlive(pid), pid };
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EPERM") return true;
    return false;
  }
}
