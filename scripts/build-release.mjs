#!/usr/bin/env node
/**
 * Assemble a self-contained vibe-agent release tarball.
 *
 * The published artifact lets a user install with only Node + curl + tar
 * on the host — no source clone, no `pnpm install`, no `next build`. This
 * script does all of that here (in CI) and packs the result.
 *
 * Layout produced (extracted by install.sh into ~/.vibe-agent/app):
 *
 *   <stage>/
 *     cli.js              the bundled host CLI (apps/host)
 *     node_modules/       the CLI's prod deps (postgres, bcryptjs, node-pty, …)
 *     runtime/bin/node    a pinned, official Node binary — the installed app
 *                         runs under this, never the user's PATH `node`
 *     web/                a deployed, runnable copy of apps/web
 *       .next/ src/ server.ts scripts/ public/ package.json tsconfig.json
 *       next.config.ts drizzle/ drizzle.config.ts node_modules/
 *
 * web-locator.ts (release mode) resolves `<cli-dir>/web` relative to cli.js,
 * so the bundle is self-locating regardless of the chosen data dir.
 *
 * Usage:
 *   node scripts/build-release.mjs [--version <v>] [--out <dir>] [--skip-build]
 *
 * Defaults: version from apps/host/package.json, platform from the host
 * (`linux-x64`, `darwin-arm64`, …), output under ./dist-release/.
 */
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  readFileSync,
  writeFileSync,
  symlinkSync,
  chmodSync,
  createReadStream,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");

// --- args ------------------------------------------------------------------
const args = process.argv.slice(2);
function flag(name, fallback) {
  const i = args.indexOf(name);
  if (i === -1) return fallback;
  const v = args[i + 1];
  if (v === undefined || v.startsWith("--")) {
    throw new Error(`${name} requires a value`);
  }
  return v;
}
const skipBuild = args.includes("--skip-build");
const hostPkg = JSON.parse(
  readFileSync(join(repoRoot, "apps/host/package.json"), "utf8"),
);
const version = flag("--version", hostPkg.version ?? "0.0.0").replace(/^v/, "");

function detectPlatform() {
  const os = process.platform === "darwin" ? "darwin" : "linux";
  const arch = process.arch === "arm64" ? "arm64" : "x64";
  return `${os}-${arch}`;
}
const platform = flag("--platform", detectPlatform());

// Pinned Node runtime bundled into the release tarball so the installed app
// never depends on the user's `node`. Must satisfy apps/host's
// `engines: ">=22"`. Bump deliberately (and re-verify against SHASUMS256).
const NODE_VERSION = flag("--node-version", "22.20.0").replace(/^v/, "");

const outDir = resolve(flag("--out", join(repoRoot, "dist-release")));
const stage = join(outDir, "stage");
const cliStage = join(outDir, ".cli-deploy");
const tarball = join(outDir, `vibe-agent-v${version}-${platform}.tar.gz`);

// --- helpers ---------------------------------------------------------------
function run(cmd, cmdArgs, opts = {}) {
  console.log(`$ ${cmd} ${cmdArgs.join(" ")}`);
  const r = spawnSync(cmd, cmdArgs, {
    cwd: opts.cwd ?? repoRoot,
    stdio: "inherit",
    env: { ...process.env, ...opts.env },
  });
  if (r.status !== 0) {
    throw new Error(`${cmd} ${cmdArgs.join(" ")} failed (exit ${r.status})`);
  }
}

function sha256(file) {
  return new Promise((res, rej) => {
    const h = createHash("sha256");
    createReadStream(file)
      .on("error", rej)
      .on("data", (d) => h.update(d))
      .on("end", () => res(h.digest("hex")));
  });
}

/**
 * Download the official Node binary for the target platform, verify it
 * against nodejs.org's published SHASUMS256.txt, and stage just the
 * executable at `<stage>/runtime/bin/node`. The launcher and installer
 * (install.sh) invoke cli.js with this binary, and every release-mode spawn
 * uses `process.execPath`, so the installed app runs entirely on the bundled
 * Node — never the user's PATH `node`.
 *
 * The build-host arch is irrelevant: nodejs.org serves a prebuilt binary for
 * each `<os>-<arch>`, and `platform` already matches Node's naming 1:1
 * (linux-x64, darwin-arm64, linux-arm64).
 */
async function stageNodeRuntime() {
  const archiveName = `node-v${NODE_VERSION}-${platform}.tar.gz`;
  const baseUrl = `https://nodejs.org/dist/v${NODE_VERSION}`;
  const dl = join(outDir, ".node-dl");
  rmSync(dl, { recursive: true, force: true });
  mkdirSync(dl, { recursive: true });

  const archivePath = join(dl, archiveName);
  const sumsPath = join(dl, "SHASUMS256.txt");
  run("curl", ["-fsSL", "-o", archivePath, `${baseUrl}/${archiveName}`]);
  run("curl", ["-fsSL", "-o", sumsPath, `${baseUrl}/SHASUMS256.txt`]);

  // Verify against the official checksum before trusting the binary. The
  // file's lines are `<sha256>  <filename>` (two spaces, sha256sum format).
  const sumLine = readFileSync(sumsPath, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.split(/\s+/)[1] === archiveName);
  if (!sumLine) {
    throw new Error(
      `no SHASUMS256 entry for ${archiveName} at ${baseUrl}/SHASUMS256.txt`,
    );
  }
  const expected = sumLine.split(/\s+/)[0];
  const actual = await sha256(archivePath);
  if (expected !== actual) {
    throw new Error(
      `Node ${archiveName} checksum mismatch:\n` +
        `  expected: ${expected}\n  actual:   ${actual}`,
    );
  }

  run("tar", ["-xzf", archivePath, "-C", dl]);
  const extracted = join(dl, `node-v${NODE_VERSION}-${platform}`, "bin", "node");
  if (!existsSync(extracted)) {
    throw new Error(`extracted Node binary missing at ${extracted}`);
  }
  // Ship only the executable — it's self-contained (npm/npx/lib aren't
  // needed to run the app), keeping the size bump to the binary alone.
  const runtimeBin = join(stage, "runtime", "bin");
  mkdirSync(runtimeBin, { recursive: true });
  const dest = join(runtimeBin, "node");
  cpSync(extracted, dest);
  chmodSync(dest, 0o755);
  rmSync(dl, { recursive: true, force: true });
  console.log(`  bundled Node v${NODE_VERSION} (${platform}) -> runtime/bin/node`);
}

/**
 * Next's production build references `serverExternalPackages` under a
 * content-hashed alias, e.g. `require("@homebridge/node-pty-...-<16hex>")`.
 * In the dev workspace that alias resolves through pnpm's store, but a
 * relocated, deployed node_modules doesn't have it — so the server's
 * instrumentation hook fails to load node-pty at boot. Recreate each alias
 * as a relative symlink to its real package inside the bundle.
 */
function aliasHashedExternals(webDir) {
  const nodeModules = join(webDir, "node_modules");
  const grep = spawnSync(
    "grep",
    ["-rhoE", 'require\\("[^"]+-[0-9a-f]{16}"\\)', join(webDir, ".next")],
    { encoding: "utf8" },
  );
  const hashed = new Set();
  for (const line of (grep.stdout ?? "").split("\n")) {
    const m = line.match(/require\("([^"]+-[0-9a-f]{16})"\)/);
    if (m) hashed.add(m[1]);
  }
  for (const name of hashed) {
    const base = name.replace(/-[0-9a-f]{16}$/, "");
    const baseParts = base.split("/");
    const basePath = join(nodeModules, ...baseParts);
    if (!existsSync(basePath)) continue; // not a node_modules package
    const aliasPath = join(nodeModules, ...name.split("/"));
    if (existsSync(aliasPath)) continue;
    mkdirSync(dirname(aliasPath), { recursive: true });
    // base and alias share the same parent dir, so the link target is just
    // the package's final path segment — keeps the symlink relocatable.
    symlinkSync(baseParts[baseParts.length - 1], aliasPath);
    console.log(`  aliased Next external ${name} -> ${baseParts.at(-1)}`);
  }
}

// --- 1. build --------------------------------------------------------------
if (!skipBuild) {
  run("pnpm", ["--filter", "@vibe/web", "build"], {
    env: { NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" },
  });
  run("pnpm", ["--filter", "vibe-agent", "build"]);
}

// --- 2. fresh staging ------------------------------------------------------
rmSync(outDir, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });

// pnpm's symlinked store isn't portable in a tarball (absolute symlinks
// into .pnpm). A hoisted node_modules gives us real, relocatable dirs.
const deployEnv = { npm_config_node_linker: "hoisted" };

// --- 3. web bundle (deployed, prod-only, self-contained node_modules) ------
// `--legacy` is required from pnpm v10 for non-injected workspaces.
run(
  "pnpm",
  ["--filter", "@vibe/web", "deploy", "--prod", "--legacy", join(stage, "web")],
  { env: deployEnv },
);

const buildId = join(stage, "web", ".next", "BUILD_ID");
if (!existsSync(buildId)) {
  throw new Error(
    `deployed web bundle is missing .next/BUILD_ID at ${buildId} — ` +
      `did 'pnpm --filter @vibe/web build' run?`,
  );
}

aliasHashedExternals(join(stage, "web"));

// --- 4. CLI (bundled cli.js + its prod node_modules) -----------------------
run(
  "pnpm",
  ["--filter", "vibe-agent", "deploy", "--prod", "--legacy", cliStage],
  { env: deployEnv },
);
const cliEntry = join(cliStage, "dist", "cli.js");
if (!existsSync(cliEntry)) {
  throw new Error(`CLI bundle missing at ${cliEntry} — did the CLI build run?`);
}
cpSync(cliEntry, join(stage, "cli.js"));
cpSync(join(cliStage, "node_modules"), join(stage, "node_modules"), {
  recursive: true,
});
rmSync(cliStage, { recursive: true, force: true });

// --- 4b. bundle a pinned Node runtime --------------------------------------
await stageNodeRuntime();

// --- 5. pack ---------------------------------------------------------------
run("tar", ["-czf", tarball, "-C", stage, "."]);
const digest = await sha256(tarball);
const sumFile = `${tarball}.sha256`;
// `<sha>  <filename>` — the format `sha256sum -c` and our install.sh expect.
writeFileSync(sumFile, `${digest}  ${tarball.split("/").pop()}\n`);

console.log("");
console.log(`✓ ${tarball}`);
console.log(`✓ ${sumFile}`);
console.log(`  sha256: ${digest}`);
