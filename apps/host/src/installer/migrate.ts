import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";

import type { WebLocation } from "./web-locator";

/**
 * Runs pending Drizzle migrations against the database identified by
 * `databaseUrl`. In workspace mode we use the existing
 * `pnpm --filter @vibe/web db:migrate` script — same command developers
 * already run by hand. In release mode we'd invoke `drizzle-kit migrate`
 * directly out of the unpacked bundle (not yet wired).
 */
export async function runMigrations(opts: {
  web: WebLocation;
  databaseUrl: string;
  onProgress?: (msg: string) => void;
}): Promise<void> {
  const onProgress = opts.onProgress ?? (() => undefined);

  let pendingFiles = 0;
  try {
    pendingFiles = readdirSync(opts.web.migrationsDir).filter((f) =>
      f.endsWith(".sql"),
    ).length;
  } catch {
    pendingFiles = 0;
  }
  if (pendingFiles === 0) {
    onProgress(`no migrations found in ${opts.web.migrationsDir}`);
    return;
  }
  onProgress(`${pendingFiles} migration files in ${opts.web.migrationsDir}`);

  if (opts.web.mode === "workspace") {
    if (!opts.web.workspaceRoot) {
      throw new Error("workspace mode without a workspace root — bug");
    }
    await runChild(
      "pnpm",
      ["--filter", "@vibe/web", "db:migrate"],
      {
        cwd: opts.web.workspaceRoot,
        env: { DATABASE_URL: opts.databaseUrl },
      },
      onProgress,
    );
    return;
  }

  // Release mode — bundled drizzle-kit runs directly, under the same Node
  // that's executing this CLI (the bundled `runtime/bin/node` in a release
  // install), so migrations never depend on the user's PATH `node`.
  await runChild(
    process.execPath,
    ["node_modules/drizzle-kit/bin.cjs", "migrate"],
    {
      cwd: opts.web.appDir,
      env: { DATABASE_URL: opts.databaseUrl },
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
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      const str = chunk.toString();
      stdout += str;
      const line = str.split("\n").map((l: string) => l.trim()).find((l: string) => l.length > 0);
      if (line) onProgress(line);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", (err) => {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        rejectProc(
          new Error(
            `${cmd} not found on PATH — install ${cmd === "pnpm" ? "pnpm" : cmd} and re-run.`,
          ),
        );
        return;
      }
      rejectProc(err);
    });
    child.once("exit", (code) => {
      if (code === 0) {
        resolveProc();
      } else {
        rejectProc(
          new Error(
            `${cmd} ${args.join(" ")} exited ${code}\n` +
              `stdout: ${stdout.trim().slice(-400)}\nstderr: ${stderr.trim().slice(-400)}`,
          ),
        );
      }
    });
  });
}
