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
 *   release     — we were installed from a prebuilt release tarball. The
 *                 web bundle ships beside the CLI as `<cli-dir>/web/`, so we
 *                 resolve it relative to this module (works regardless of the
 *                 chosen data dir). A `<data-dir>/web/current/` layout is also
 *                 accepted as a fallback.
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

  // Release (bundled): the published tarball lays the web bundle next to
  // the CLI as `<cli-dir>/web/`. `startFrom` defaults to this module's
  // directory (the unpacked CLI's dir), so this resolves without relying
  // on the data dir the operator picked.
  const bundledDir = join(resolve(startFrom), "web");
  const currentDir = join(dataDir, "web", "current");
  for (const releaseDir of [bundledDir, currentDir]) {
    if (existsSync(join(releaseDir, "package.json"))) {
      return {
        mode: "release",
        appDir: releaseDir,
        workspaceRoot: null,
        migrationsDir: join(releaseDir, "drizzle"),
      };
    }
  }

  throw new Error(
    "Could not find a vibe-agent web app to run.\n" +
      `Looked for:\n  - a workspace root above ${startFrom}\n` +
      `  - a bundled web app at ${bundledDir}\n  - ${currentDir}\n` +
      "If you're developing inside the monorepo, run the CLI from the repo. " +
      "If this is a release install, the web bundle is missing from the " +
      "tarball — re-run install.sh.",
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
