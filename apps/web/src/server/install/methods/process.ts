import "server-only";

import { type ChildProcess, spawn } from "node:child_process";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { hosts } from "@/lib/db/schema/hosts";
import type { InstallOptions } from "@/lib/validations/install-job-schema";

import { locateHostCli } from "../locate-host-cli";
import type { InstallStrategyContext, InstallStrategyHandle } from "./types";

/** How long we wait for the host to register its WS connection. */
const READINESS_TIMEOUT_MS = 30_000;
/** Polling interval for the readiness check. */
const READINESS_POLL_MS = 750;

/**
 * Start the host agent as a child of the web app's Node process.
 *
 * After spawn, polls the `hosts` row for `status = connected` so the
 * install succeeds the moment the agent's WS handshake lands (not on
 * child exit — the child is a long-lived daemon).
 */
export function startProcessInstall(
  ctx: InstallStrategyContext,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- reserved for future options (data dir override etc.)
  _options: InstallOptions,
): InstallStrategyHandle {
  const cli = locateHostCli();

  ctx.log(
    "system",
    `Spawning host agent via ${cli.kind === "compiled" ? "node" : "tsx"}: ${cli.script}`,
  );

  const child: ChildProcess = spawn(
    cli.interpreter,
    [cli.script, "host"],
    {
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        VIBE_HOST_KEY: ctx.hostKey,
        VIBE_WEB_URL: ctx.webUrl,
      },
    },
  );

  if (typeof child.pid === "number") {
    ctx.onSpawn(child.pid);
    ctx.log("system", `Host agent started (pid ${child.pid}). Waiting for WS connection…`);
  } else {
    ctx.fail("Failed to spawn host process (no pid).");
    return { kill: () => {}, awaitExit: Promise.resolve() };
  }

  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => ctx.log("stdout", chunk));
  child.stderr?.on("data", (chunk: string) => ctx.log("stderr", chunk));

  let readinessSettled = false;
  const readinessDeadline = Date.now() + READINESS_TIMEOUT_MS;

  const pollReady = async (): Promise<void> => {
    if (readinessSettled) return;
    try {
      const [row] = await db
        .select({ status: hosts.status })
        .from(hosts)
        .where(eq(hosts.id, ctx.hostId))
        .limit(1);
      if (row && row.status === "connected") {
        readinessSettled = true;
        ctx.log("system", "Host connected — install complete.");
        ctx.markSucceeded();
        return;
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      ctx.log("system", `Readiness poll error: ${message}`);
    }
    if (Date.now() >= readinessDeadline) {
      readinessSettled = true;
      ctx.fail(
        `Host did not connect within ${READINESS_TIMEOUT_MS / 1000}s. ` +
          `Check the log output above for errors.`,
      );
      try {
        child.kill("SIGTERM");
      } catch {
        // already dead
      }
      return;
    }
    setTimeout(() => void pollReady(), READINESS_POLL_MS);
  };
  setTimeout(() => void pollReady(), READINESS_POLL_MS);

  const exited = new Promise<void>((resolveExit) => {
    child.on("error", (err) => {
      ctx.log("system", `Spawn error: ${err.message}`);
      readinessSettled = true;
      ctx.fail(err.message);
      resolveExit();
    });
    child.on("exit", (code, signal) => {
      const detail =
        signal !== null
          ? `signal ${signal}`
          : `exit code ${code ?? "unknown"}`;
      readinessSettled = true;
      ctx.log("system", `Host process exited (${detail}).`);
      // If we already declared `succeeded`, this is the user (or
      // someone) stopping the host — leave the job alone. Otherwise
      // it's an unexpected early exit.
      ctx.onExit(false, `Host process exited with ${detail} before connecting.`);
      resolveExit();
    });
  });

  return {
    kill: () => {
      readinessSettled = true;
      try {
        child.kill("SIGTERM");
      } catch {
        // already dead
      }
    },
    awaitExit: exited,
  };
}
