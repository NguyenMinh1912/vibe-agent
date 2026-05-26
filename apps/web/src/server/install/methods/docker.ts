import "server-only";

import { type ChildProcess, spawn } from "node:child_process";

import type { InstallOptions } from "@/lib/validations/install-job-schema";

import type { InstallStrategyContext, InstallStrategyHandle } from "./types";

const DEFAULT_IMAGE = "vibe-agent:host";

/**
 * Run the host container via `docker run -d`. The job succeeds once
 * docker prints the container id; long-term lifecycle is then owned
 * by docker (`restart unless-stopped`).
 */
export function startDockerInstall(
  ctx: InstallStrategyContext,
  options: InstallOptions,
): InstallStrategyHandle {
  const image = options.dockerImage ?? DEFAULT_IMAGE;
  const args = [
    "run",
    "-d",
    "--name",
    "vibe-host",
    "--restart",
    "unless-stopped",
    "-e",
    `VIBE_WEB_URL=${ctx.webUrl}`,
    "-e",
    `VIBE_HOST_KEY=${ctx.hostKey}`,
    "-v",
    "vibe-host-data:/data",
  ];
  if (options.reposPath) {
    args.push("-v", `${options.reposPath}:/workspace`);
  }
  args.push(image);

  ctx.log("system", `Running: docker ${args.join(" ")}`);

  const child: ChildProcess = spawn("docker", args, {
    stdio: ["ignore", "pipe", "pipe"],
  });

  let containerIdBuf = "";
  child.stdout?.setEncoding("utf8");
  child.stderr?.setEncoding("utf8");
  child.stdout?.on("data", (chunk: string) => {
    containerIdBuf += chunk;
    ctx.log("stdout", chunk);
  });
  child.stderr?.on("data", (chunk: string) => ctx.log("stderr", chunk));

  const exited = new Promise<void>((resolveExit) => {
    child.on("error", (err) => {
      ctx.log("system", `Docker spawn error: ${err.message}`);
      ctx.fail(err.message);
      resolveExit();
    });
    child.on("exit", (code) => {
      if (code === 0) {
        const containerId = containerIdBuf.trim().split("\n").pop() ?? "";
        if (containerId) ctx.onSpawn(containerId);
        ctx.markSucceeded();
      } else {
        ctx.onExit(
          false,
          `docker run exited with code ${code ?? "unknown"}`,
        );
      }
      resolveExit();
    });
  });

  return {
    kill: () => {
      try {
        child.kill("SIGTERM");
      } catch {
        // already dead
      }
    },
    awaitExit: exited,
  };
}
