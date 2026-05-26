import { createWriteStream } from "node:fs";
import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { spawn } from "node:child_process";

import { detectPlatform, EMBEDDED_PG_VERSION, jarUrl } from "./platform";

/**
 * Downloads + extracts the embedded Postgres binary set into `binDir`.
 * Idempotent: if `binDir/bin/postgres` already exists we skip everything.
 *
 * Layout after extract:
 *   <binDir>/bin/postgres     <- postmaster
 *   <binDir>/bin/initdb       <- cluster init
 *   <binDir>/bin/pg_ctl
 *   <binDir>/bin/psql
 *   <binDir>/lib/...
 *   <binDir>/share/...
 */
export async function ensurePostgresBinary(
  binDir: string,
  opts: { version?: string; onProgress?: (msg: string) => void } = {},
): Promise<{ binDir: string; version: string }> {
  const version = opts.version ?? EMBEDDED_PG_VERSION;
  const onProgress = opts.onProgress ?? (() => undefined);
  const postgresBin = join(binDir, "bin", "postgres");
  if (await fileExists(postgresBin)) {
    onProgress(`postgres binary already present at ${postgresBin}`);
    return { binDir, version };
  }

  await mkdir(binDir, { recursive: true });
  const platform = detectPlatform();
  const url = jarUrl(platform, version);

  const tmpRoot = await mkdtemp(join(tmpdir(), "vibe-pg-"));
  const jarPath = join(tmpRoot, "embedded-pg.jar");
  const extractRoot = join(tmpRoot, "jar");
  const txzExtractRoot = join(tmpRoot, "txz");
  try {
    onProgress(`downloading ${url}`);
    await downloadToFile(url, jarPath);

    // A Zonky JAR is a plain zip — unzip it. We do that with `tar` only
    // for the .txz step; for the JAR we use the system `unzip` if
    // available, falling back to Node's built-in zip via jszip-style
    // parsing isn't trivial, so we shell out.
    await mkdir(extractRoot, { recursive: true });
    onProgress(`extracting JAR`);
    await runUnzip(jarPath, extractRoot);

    // Inside is `postgres-<slug>.txz`.
    const txzName = await findTxz(extractRoot);
    if (!txzName) {
      throw new Error(
        `expected a .txz archive inside ${jarPath} but found none`,
      );
    }
    const txzPath = join(extractRoot, txzName);

    await mkdir(txzExtractRoot, { recursive: true });
    onProgress(`extracting ${txzName}`);
    await runTarXz(txzPath, txzExtractRoot);

    // Move into place atomically.
    await mkdir(dirname(binDir), { recursive: true });
    const stagingDir = join(tmpRoot, "staged");
    await rename(txzExtractRoot, stagingDir);
    await rm(binDir, { recursive: true, force: true });
    await rename(stagingDir, binDir);

    // Make sure the binaries are executable (tar should preserve, but
    // some Node versions on some filesystems drop the bit).
    for (const f of ["postgres", "initdb", "pg_ctl", "psql"]) {
      const p = join(binDir, "bin", f);
      if (await fileExists(p)) await chmod(p, 0o755);
    }

    onProgress(`postgres ${version} ready at ${binDir}`);
    return { binDir, version };
  } finally {
    await rm(tmpRoot, { recursive: true, force: true });
  }
}

async function fileExists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function downloadToFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`download failed: ${res.status} ${res.statusText} ${url}`);
  }
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(dest));
}

async function runTarXz(archive: string, destDir: string): Promise<void> {
  // Zonky's Postgres bundles ship as `.txz` (tar + xz). The Node `tar`
  // package only handles gzip, so we shell out to system `tar`, which
  // on Linux/macOS supports `-J` (xz) out of the box.
  await new Promise<void>((resolveProc, rejectProc) => {
    const child = spawn("tar", ["-xJf", archive, "-C", destDir], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", (err) => {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        rejectProc(
          new Error(
            "`tar` with xz support is required to unpack the embedded " +
              "Postgres bundle. Install GNU tar / bsdtar and re-run.",
          ),
        );
        return;
      }
      rejectProc(err);
    });
    child.once("exit", (code) => {
      if (code === 0) resolveProc();
      else rejectProc(new Error(`tar -xJf exited ${code}: ${stderr.trim()}`));
    });
  });
}

async function runUnzip(jarPath: string, destDir: string): Promise<void> {
  // `unzip` is on every macOS box, every Debian/Ubuntu base image, and
  // every minimal Alpine via apk. If it's missing we surface a clear
  // error rather than trying to bundle a JS zip lib (which would add
  // ~70 KB to the tarball for a one-shot install step).
  await new Promise<void>((resolveProc, rejectProc) => {
    const child = spawn("unzip", ["-q", jarPath, "-d", destDir], {
      stdio: ["ignore", "ignore", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", (err) => {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        rejectProc(
          new Error(
            "`unzip` is required to extract the embedded Postgres bundle. " +
              "Install it (apt-get install unzip / brew install unzip) and re-run.",
          ),
        );
        return;
      }
      rejectProc(err);
    });
    child.once("exit", (code) => {
      if (code === 0) resolveProc();
      else rejectProc(new Error(`unzip exited ${code}: ${stderr.trim()}`));
    });
  });
}

async function findTxz(dir: string): Promise<string | null> {
  const entries = await readdir(dir);
  return entries.find((e) => e.endsWith(".txz")) ?? null;
}
