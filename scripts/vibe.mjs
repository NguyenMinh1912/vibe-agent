#!/usr/bin/env node
/**
 * Workspace entry for `pnpm vibe <command> [args...]`.
 *
 * Runs the compiled installer CLI at apps/host/dist/cli.js. If the
 * binary is missing or older than its source, we rebuild it first
 * so the user never has to remember `pnpm host:build` separately.
 *
 * Why not just exec tsx on apps/host/src/cli.ts? Two reasons:
 *   - the workspace's @vibe/host-protocol package has a CJS/ESM zod
 *     resolution wrinkle that tsx trips on but tsup-bundled output
 *     doesn't,
 *   - the bundled CLI starts in <50 ms vs tsx's ~700 ms cold-start.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, statSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = dirname(here);
const cliEntry = join(repoRoot, "apps/host/dist/cli.js");
const sourceDir = join(repoRoot, "apps/host/src");

function needsRebuild() {
  if (!existsSync(cliEntry)) return true;
  const cliMtime = statSync(cliEntry).mtimeMs;
  let newest = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && full.endsWith(".ts")) {
        const m = statSync(full).mtimeMs;
        if (m > newest) newest = m;
      }
    }
  };
  walk(sourceDir);
  return newest > cliMtime;
}

if (needsRebuild()) {
  process.stdout.write("[vibe] building CLI…\n");
  const r = spawnSync("pnpm", ["--filter", "vibe-agent", "build"], {
    cwd: repoRoot,
    stdio: "inherit",
  });
  if (r.status !== 0) {
    process.exit(r.status ?? 1);
  }
}

const child = spawn(process.execPath, [cliEntry, ...process.argv.slice(2)], {
  stdio: "inherit",
  cwd: process.cwd(),
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
