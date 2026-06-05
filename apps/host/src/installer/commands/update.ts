import { spawn } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import pc from "picocolors";

import { buildPaths, resolveDataDir, resolveSelfCliPath } from "../paths";
import { readConfig, readSecretsEnv } from "../config-store";
import { createReporter } from "../reporter";
import { cliName } from "../cli-name";
import { locateWeb, type WebLocation } from "../web-locator";
import { ensureWebBuilt } from "../web-build";
import { runMigrations } from "../migrate";
import {
  getWebStatus,
  startWebApp,
  stopWebApp,
} from "../web-runner";
import { getHostStatus, startHostAgent, stopHostAgent } from "../host-runner";

export type UpdateOptions = {
  dataDir?: string;
  /** Skip `git pull` — rebuild from whatever is already checked out. */
  skipPull?: boolean;
  /** Skip the `pnpm install` step even if the lockfile changed. */
  skipDeps?: boolean;
  /** Skip running pending Drizzle migrations. */
  skipMigrate?: boolean;
  /** Skip `next build`. */
  skipBuild?: boolean;
  /** Force `next build` even when no source files appear to have changed. */
  forceBuild?: boolean;
  /** Don't restart the web app after updating (useful for staged updates). */
  noRestart?: boolean;
};

/**
 * Pulls the latest code, re-installs dependencies if the lockfile moved,
 * applies any pending DB migrations, rebuilds the web app, and restarts
 * the running services. Refuses to run if no install exists at the
 * target data dir.
 */
export async function runUpdate(opts: UpdateOptions): Promise<void> {
  const reporter = createReporter();
  const paths = buildPaths(resolveDataDir(opts.dataDir));
  const config = await readConfig(paths.configFile);
  if (!config) {
    reporter.fail(
      `no install detected at ${paths.root}. Run ` +
        `${pc.bold(`${cliName()} install`)} first.`,
    );
    process.exit(1);
  }
  const secrets = await readSecretsEnv(paths.secretsFile);
  if (
    !secrets ||
    !secrets.DATABASE_URL ||
    !secrets.AUTH_SECRET ||
    !secrets.MCP_SECRET_KEY
  ) {
    reporter.fail(
      `secrets.env missing or incomplete at ${paths.secretsFile}`,
    );
    process.exit(1);
  }

  const web = locateWeb(paths.root);
  reporter.log(
    `${pc.bold(pc.cyan("vibe-agent update"))} — refreshing the install at ${pc.dim(paths.root)}\n`,
  );
  reporter.log(pc.dim(`  Web app source: ${web.mode} (${web.appDir})`));

  if (web.mode === "release") {
    reporter.fail(
      `release-bundle updates are not yet supported. ` +
        `For now, re-run ${pc.bold(`${cliName()} install`)} ` +
        `to fetch a newer bundle.`,
    );
    process.exit(1);
  }

  // Snapshot what could have moved so we know what work to do.
  const before = await snapshotWorkspace(web);

  // 1) git pull — workspace mode only.
  if (opts.skipPull) {
    reporter.warn("Skipping git pull (per --skip-pull).");
  } else {
    await reporter.step("Pulling latest code", async (note) => {
      await gitPull(web, note);
    });
  }

  const after = await snapshotWorkspace(web);
  const codeChanged = before.headSha !== after.headSha;
  const lockfileChanged = before.lockfileMtime !== after.lockfileMtime;
  const migrationsChanged =
    before.migrationsSignature !== after.migrationsSignature;

  if (opts.skipPull) {
    reporter.log(
      pc.dim(`  HEAD ${after.headSha?.slice(0, 8) ?? "unknown"} (unchanged — pull skipped)`),
    );
  } else if (codeChanged) {
    reporter.log(
      pc.dim(
        `  HEAD moved ${before.headSha?.slice(0, 8) ?? "?"} → ${after.headSha?.slice(0, 8) ?? "?"}`,
      ),
    );
  } else {
    reporter.log(pc.dim(`  Already at ${after.headSha?.slice(0, 8) ?? "HEAD"}`));
  }

  // 2) pnpm install — only if the lockfile actually moved.
  const needsDeps = lockfileChanged && !opts.skipDeps;
  if (lockfileChanged && opts.skipDeps) {
    reporter.warn("Lockfile changed but --skip-deps was passed.");
  }
  if (needsDeps) {
    await reporter.step("Installing dependencies", async (note) => {
      await pnpmInstall(web, note);
    });
  }

  // 3) Stop the services — web down before re-running migrations and
  //    rebuilding so we don't race against a partial build; host daemon
  //    first so it isn't left dialing a web app that's going away.
  const pairMode = config.host.local;
  const hostPreviouslyRunning =
    pairMode && (await getHostStatus(paths.host.pidFile)).running;
  if (hostPreviouslyRunning) {
    await reporter.step("Stopping local host agent", async (note) => {
      await stopHostAgent({ pidFile: paths.host.pidFile, onProgress: note });
    });
  }
  const previouslyRunning = (await getWebStatus(paths.web.pidFile)).running;
  if (previouslyRunning) {
    await reporter.step("Stopping web app", async (note) => {
      await stopWebApp({ pidFile: paths.web.pidFile, onProgress: note });
    });
  } else {
    reporter.log(pc.dim("  Web app was not running."));
  }

  // 4) Migrations. Always run if new migration files appeared; otherwise
  //    safe to skip — drizzle-kit's no-op cost is small but we save a
  //    Node startup when nothing changed.
  if (opts.skipMigrate) {
    reporter.warn("Skipping migrations (per --skip-migrate).");
  } else if (migrationsChanged || codeChanged) {
    await reporter.step("Running database migrations", async (note) => {
      await runMigrations({
        web,
        databaseUrl: secrets.DATABASE_URL!,
        onProgress: note,
      });
    });
  } else {
    reporter.log(pc.dim("  No new migrations."));
  }

  // 5) Rebuild. `ensureWebBuilt` is a no-op when BUILD_ID exists, so we
  //    pass `force: true` whenever the working tree could have produced
  //    different output.
  if (opts.skipBuild) {
    reporter.warn("Skipping web build (per --skip-build).");
  } else {
    const force = Boolean(opts.forceBuild || codeChanged || needsDeps);
    await reporter.step("Building web app", async (note) => {
      await ensureWebBuilt({ web, force, onProgress: note });
    });
  }

  // 6) Restart web (only if it was running before, unless --no-restart).
  if (opts.noRestart) {
    reporter.warn(
      `Skipping web app restart (per --no-restart). Run ` +
        `${pc.bold(`${cliName()} start`)} when ready.`,
    );
  } else if (previouslyRunning) {
    const pid = await reporter.step(
      `Starting web app on port ${config.web.port}`,
      async () =>
        await startWebApp({
          web,
          port: config.web.port,
          databaseUrl: secrets.DATABASE_URL!,
          authSecret: secrets.AUTH_SECRET!,
          mcpSecretKey: secrets.MCP_SECRET_KEY!,
          pidFile: paths.web.pidFile,
          logFile: paths.web.log,
          extraEnv: pairMode ? { VIBE_IN_PROCESS_HOST: "false" } : undefined,
        }),
    );
    reporter.ok(`Web app restarted (pid ${pid})`);
    if (hostPreviouslyRunning && secrets.VIBE_HOST_KEY) {
      const hostPid = await reporter.step(
        "Starting local host agent",
        async () =>
          await startHostAgent({
            nodePath: process.execPath,
            cliPath: resolveSelfCliPath(),
            hostKey: secrets.VIBE_HOST_KEY!,
            webUrl: `http://localhost:${config.web.port}`,
            dbPath: paths.host.dbFile,
            pidFile: paths.host.pidFile,
            logFile: paths.host.log,
          }),
      );
      reporter.ok(`Local host agent restarted (pid ${hostPid})`);
    }
  } else {
    reporter.log(
      pc.dim(
        `  Web app left stopped. Run ${pc.bold(`${cliName()} start`)} when ready.`,
      ),
    );
  }

  reporter.log(
    `\n  ${pc.bold(pc.green("vibe-agent update complete."))}\n` +
      `    ${pc.dim("web      ")}http://localhost:${config.web.port}\n` +
      `    ${pc.dim("data     ")}${paths.root}\n`,
  );
}

type WorkspaceSnapshot = {
  headSha: string | null;
  lockfileMtime: number | null;
  migrationsSignature: string;
};

async function snapshotWorkspace(web: WebLocation): Promise<WorkspaceSnapshot> {
  const repoRoot = web.workspaceRoot ?? web.appDir;
  const headSha = await readHeadSha(repoRoot);
  const lockfileMtime = readMtime(join(repoRoot, "pnpm-lock.yaml"));
  const migrationsSignature = await readMigrationsSignature(web.migrationsDir);
  return { headSha, lockfileMtime, migrationsSignature };
}

async function readHeadSha(repoRoot: string): Promise<string | null> {
  try {
    return (
      await runCapture("git", ["rev-parse", "HEAD"], { cwd: repoRoot })
    ).trim();
  } catch {
    return null;
  }
}

function readMtime(file: string): number | null {
  if (!existsSync(file)) return null;
  try {
    return statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

async function readMigrationsSignature(dir: string): Promise<string> {
  if (!existsSync(dir)) return "";
  try {
    return readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .join(",");
  } catch {
    return "";
  }
}

async function gitPull(
  web: WebLocation,
  onProgress: (msg: string) => void,
): Promise<void> {
  const cwd = web.workspaceRoot ?? web.appDir;
  // Refuse to pull on top of a dirty tree — preserves uncommitted work.
  const dirty = (await runCapture("git", ["status", "--porcelain"], { cwd }))
    .trim();
  if (dirty.length > 0) {
    throw new Error(
      `working tree at ${cwd} has uncommitted changes — commit or stash before running update`,
    );
  }
  await runChild(
    "git",
    ["pull", "--ff-only"],
    { cwd, env: {} },
    onProgress,
  );
}

async function pnpmInstall(
  web: WebLocation,
  onProgress: (msg: string) => void,
): Promise<void> {
  const cwd = web.workspaceRoot ?? web.appDir;
  await runChild(
    "pnpm",
    ["install", "--frozen-lockfile"],
    { cwd, env: {} },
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

async function runCapture(
  cmd: string,
  args: readonly string[],
  opts: { cwd: string },
): Promise<string> {
  return await new Promise<string>((resolveProc, rejectProc) => {
    const child = spawn(cmd, args, {
      cwd: opts.cwd,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.once("error", (err) => rejectProc(err));
    child.once("exit", (code) => {
      if (code === 0) resolveProc(stdout);
      else
        rejectProc(
          new Error(
            `${cmd} ${args.join(" ")} exited ${code}: ${stderr.trim().slice(-200)}`,
          ),
        );
    });
  });
}
