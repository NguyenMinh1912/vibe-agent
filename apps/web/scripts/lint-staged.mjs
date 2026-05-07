#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(webRoot, "..", "..");

const LINT_EXTS = new Set([".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx"]);

function listStagedFiles() {
  const result = spawnSync(
    "git",
    ["diff", "--name-only", "--cached", "--diff-filter=ACMR"],
    { cwd: repoRoot, encoding: "utf8" },
  );
  if (result.status !== 0) {
    process.stderr.write(result.stderr || "git diff failed\n");
    process.exit(result.status ?? 1);
  }
  return result.stdout.split("\n").map((f) => f.trim()).filter(Boolean);
}

const webRelPrefix = `${path.relative(repoRoot, webRoot).replaceAll(path.sep, "/")}/`;

const stagedWebFiles = listStagedFiles()
  .filter((f) => f.startsWith(webRelPrefix) && LINT_EXTS.has(path.extname(f)))
  .map((f) => path.relative(webRoot, path.resolve(repoRoot, f)));

if (stagedWebFiles.length === 0) {
  console.log("[lint:staged] No staged files in apps/web to lint.");
  process.exit(0);
}

console.log(`[lint:staged] Linting ${stagedWebFiles.length} staged file(s):`);
for (const f of stagedWebFiles) console.log(`  ${f}`);

const child = spawn("eslint", stagedWebFiles, {
  cwd: webRoot,
  stdio: "inherit",
  shell: process.platform === "win32",
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
