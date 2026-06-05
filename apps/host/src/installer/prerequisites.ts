import { spawn } from "node:child_process";

export type Prerequisite = {
  /** Human-readable name shown in the error list. */
  name: string;
  /** True when the prerequisite is satisfied. */
  ok: boolean;
  /** When `ok` is false, a one-line install hint. */
  hint?: string;
  /** Detected version (or other useful detail) when present. */
  detail?: string;
};

/**
 * What this install actually needs, so we only gate on the tools the chosen
 * path will use. A prebuilt release install never builds (no pnpm), and the
 * embedded-Postgres extractor (unzip + tar -J) is irrelevant with an external
 * database.
 */
export type PrereqContext = {
  /** "workspace" builds from source with pnpm; "release" ships prebuilt. */
  webMode: "workspace" | "release";
  /** True when embedded Postgres binaries will be downloaded + extracted. */
  needEmbeddedPostgres: boolean;
};

/**
 * Runs the checks relevant to this install in parallel and returns the full
 * list, including successes. Callers decide whether any failures should block.
 */
export async function checkPrerequisites(
  ctx: PrereqContext,
): Promise<Prerequisite[]> {
  const checks: Array<Promise<Prerequisite>> = [checkNode()];
  // pnpm is only used to build/run from a source workspace; a release bundle
  // is prebuilt and runs under its own bundled Node.
  if (ctx.webMode === "workspace") checks.push(checkPnpm());
  // unzip + tar(xz) only extract the embedded Postgres bundle.
  if (ctx.needEmbeddedPostgres) checks.push(checkUnzip(), checkTarXz());
  // git is needed at runtime for per-issue worktrees, regardless of mode.
  checks.push(checkGit());
  return await Promise.all(checks);
}

export function summarisePrereqs(results: Prerequisite[]): {
  ok: boolean;
  failed: Prerequisite[];
} {
  const failed = results.filter((r) => !r.ok);
  return { ok: failed.length === 0, failed };
}

async function checkNode(): Promise<Prerequisite> {
  const major = Number.parseInt(
    process.versions.node.split(".")[0] ?? "",
    10,
  );
  const ok = Number.isFinite(major) && major >= 22;
  return {
    name: "Node.js >= 22",
    ok,
    hint: ok
      ? undefined
      : "Install Node 22+ (use nvm: `nvm install 22 && nvm use 22`).",
    detail: `v${process.versions.node}`,
  };
}

async function checkPnpm(): Promise<Prerequisite> {
  const v = await captureVersion("pnpm", ["--version"]);
  return {
    name: "pnpm",
    ok: v !== null,
    hint:
      v === null
        ? "Install pnpm (`corepack enable pnpm` or `npm i -g pnpm`)."
        : undefined,
    detail: v ?? undefined,
  };
}

async function checkUnzip(): Promise<Prerequisite> {
  const present = await commandExists("unzip");
  return {
    name: "unzip",
    ok: present,
    hint: present
      ? undefined
      : "Install with `sudo apt-get install -y unzip`.",
  };
}

async function checkTarXz(): Promise<Prerequisite> {
  // Most modern tar binaries support -J (xz). We confirm by asking
  // tar for its help and grepping. Fall back to running `tar --version`
  // if --help isn't available.
  const help = await captureCommand("tar", ["--help"]);
  const ok =
    typeof help === "string" && (help.includes("-J") || help.includes("xz"));
  return {
    name: "tar with xz support (-J)",
    ok,
    hint: ok
      ? undefined
      : "Install GNU tar / bsdtar with xz (`sudo apt-get install -y tar xz-utils`).",
  };
}

async function checkGit(): Promise<Prerequisite> {
  const v = await captureVersion("git", ["--version"]);
  return {
    name: "git",
    ok: v !== null,
    hint:
      v === null ? "Install with `sudo apt-get install -y git`." : undefined,
    detail: v ?? undefined,
  };
}

async function commandExists(cmd: string): Promise<boolean> {
  return await new Promise<boolean>((resolveCheck) => {
    const child = spawn(cmd, ["--version"], {
      stdio: ["ignore", "ignore", "ignore"],
    });
    child.once("error", () => resolveCheck(false));
    child.once("exit", (code) => resolveCheck(code !== null));
  });
}

async function captureVersion(
  cmd: string,
  args: readonly string[],
): Promise<string | null> {
  const out = await captureCommand(cmd, args);
  if (out === null) return null;
  return out.split("\n")[0]?.trim() ?? out.trim();
}

async function captureCommand(
  cmd: string,
  args: readonly string[],
): Promise<string | null> {
  return await new Promise<string | null>((resolveCheck) => {
    const child = spawn(cmd, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString()));
    child.once("error", () => resolveCheck(null));
    child.once("exit", (code) => {
      if (code === 0) {
        resolveCheck(stdout || stderr);
      } else {
        resolveCheck(null);
      }
    });
  });
}
