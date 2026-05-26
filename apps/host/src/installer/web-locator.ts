import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

export type WebLocation = {
  mode: "workspace" | "release";
  /** Absolute path to the apps/web directory or release `current/`. */
  appDir: string;
  /** Absolute path to the workspace root (used to run pnpm). Only set for workspace mode. */
  workspaceRoot: string | null;
  /** Absolute path to the directory containing .sql migration files. */
  migrationsDir: string;
};

/**
 * Decide where the web app lives. Two modes:
 *
 *   workspace   — we're running from inside the monorepo (dev / pre-publish).
 *                 Walks up from this file looking for a pnpm-workspace.yaml +
 *                 apps/web/package.json. This is the path used today.
 *
 *   release     — we were installed via `npx vibe-agent` and the web bundle
 *                 was unpacked at <data-dir>/web/current/. Not yet wired
 *                 (release pipeline lands in a later phase) but the shape
 *                 of the contract is fixed here so the call sites can use
 *                 the same locator regardless of mode.
 */
export function locateWeb(
  dataDir: string,
  startFrom: string = import.meta.url.startsWith("file://")
    ? new URL(".", import.meta.url).pathname
    : process.cwd(),
): WebLocation {
  const workspace = findWorkspaceRoot(startFrom);
  if (workspace) {
    const appDir = join(workspace, "apps", "web");
    const migrationsDir = join(appDir, "drizzle");
    if (existsSync(join(appDir, "package.json"))) {
      return {
        mode: "workspace",
        appDir,
        workspaceRoot: workspace,
        migrationsDir,
      };
    }
  }

  const releaseDir = join(dataDir, "web", "current");
  if (existsSync(join(releaseDir, "package.json"))) {
    return {
      mode: "release",
      appDir: releaseDir,
      workspaceRoot: null,
      migrationsDir: join(releaseDir, "drizzle"),
    };
  }

  throw new Error(
    "Could not find a vibe-agent web app to run.\n" +
      `Looked for:\n  - a workspace root above ${startFrom}\n  - ${releaseDir}\n` +
      "If you're developing inside the monorepo, run the CLI from the repo. " +
      "If this is a fresh `npx vibe-agent` install, the web bundle download " +
      "step hasn't run yet — re-run `vibe-agent install`.",
  );
}

function findWorkspaceRoot(from: string): string | null {
  let dir = resolve(from);
  // Walk up at most 30 levels to avoid runaway loops on weird FS setups.
  for (let depth = 0; depth < 30; depth++) {
    if (
      existsSync(join(dir, "pnpm-workspace.yaml")) &&
      existsSync(join(dir, "apps", "web", "package.json"))
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
  return null;
}
