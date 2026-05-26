import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import type { WebLocation } from "./web-locator";

/**
 * Make sure the Next.js production build exists at the web app dir.
 * Workspace mode shells out to `pnpm --filter @vibe/web build`; release
 * mode (not wired yet) ships a pre-built bundle so this is a no-op.
 */
export async function ensureWebBuilt(opts: {
  web: WebLocation;
  /** Force a rebuild even if `.next/BUILD_ID` exists. */
  force?: boolean;
  onProgress?: (msg: string) => void;
}): Promise<void> {
  const onProgress = opts.onProgress ?? (() => undefined);
  const buildId = join(opts.web.appDir, ".next", "BUILD_ID");
  if (!opts.force && existsSync(buildId)) {
    onProgress(`existing build detected (${buildId})`);
    return;
  }

  if (opts.web.mode === "release") {
    throw new Error(
      `release bundle is missing .next/BUILD_ID at ${opts.web.appDir}. ` +
        `The published tarball should be pre-built — try re-running install.`,
    );
  }
  if (!opts.web.workspaceRoot) {
    throw new Error("workspace mode without a workspace root — bug");
  }

  await runChild(
    "pnpm",
    ["--filter", "@vibe/web", "build"],
    {
      cwd: opts.web.workspaceRoot,
      env: { NODE_ENV: "production" },
    },
    onProgress,
  );
}

async function runChild(
  cmd: string,
  args: readonly string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv },
  onProgress: (msg: string) => void,
): Promise<void> {
  await new Promise<void>((resolveProc, rejectProc) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let lastLine = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      const line = chunk
        .toString()
        .split("\n")
        .map((l: string) => l.trim())
        .filter((l: string) => l.length > 0)
        .pop();
      if (line) {
        lastLine = line;
        onProgress(line);
      }
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", (err) => {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        rejectProc(new Error(`${cmd} not found on PATH`));
        return;
      }
      rejectProc(err);
    });
    child.once("exit", (code) => {
      if (code === 0) resolveProc();
      else
        rejectProc(
          new Error(
            `${cmd} ${args.join(" ")} exited ${code}: ${lastLine || stderr.trim().slice(-300)}`,
          ),
        );
    });
  });
}
