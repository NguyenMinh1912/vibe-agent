import { mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";

import pc from "picocolors";

import { buildPaths, resolveDataDir, type DataPaths } from "../paths";
import {
  INSTALLER_CONFIG_VERSION,
  readConfig,
  writeConfig,
  writeSecretsEnv,
  type InstallerConfig,
} from "../config-store";
import {
  runPromptFlow,
  type InstallAnswers,
  type InstallFlagOverrides,
} from "../prompts";
import {
  buildDatabaseUrl,
  initAndStartPostgres,
} from "../postgres/manager";
import { ensureDatabase } from "../postgres/database";
import { createReporter } from "../reporter";
import { locateWeb } from "../web-locator";
import { runMigrations } from "../migrate";
import { seedAdminUser } from "../admin-seed";
import { startWebApp } from "../web-runner";
import { ensureWebBuilt } from "../web-build";
import { writeAutostartUnit, type AutostartPlan } from "../autostart";
import { checkPrerequisites, summarisePrereqs } from "../prerequisites";

const DB_USER = "vibe";
const DB_NAME = "vibe_agent";

export async function runInstall(overrides: InstallFlagOverrides): Promise<void> {
  const reporter = createReporter();
  reporter.log(
    `${pc.bold(pc.cyan("vibe-agent installer"))} — setting up vibe-agent on this machine\n`,
  );

  // Fail fast on missing prereqs — every subsequent step assumes these.
  const prereqs = await checkPrerequisites();
  const { ok, failed } = summarisePrereqs(prereqs);
  for (const r of prereqs) {
    const mark = r.ok ? pc.green("✓") : pc.red("✗");
    const detail = r.detail ? pc.dim(` (${r.detail})`) : "";
    reporter.log(`  ${mark} ${r.name}${detail}`);
  }
  if (!ok) {
    reporter.log("");
    reporter.fail("missing prerequisites — install the items above and re-run:");
    for (const f of failed) {
      if (f.hint) reporter.log(`    ${pc.cyan(f.hint)}`);
    }
    process.exit(1);
  }
  reporter.log("");

  const defaultDataDir = resolveDataDir(overrides.dataDir);
  const provisionalPaths = buildPaths(defaultDataDir);

  const existing = await readConfig(provisionalPaths.configFile).catch(
    (err) => {
      throw new Error(
        `failed to read existing config at ${provisionalPaths.configFile}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    },
  );
  if (existing) {
    reporter.warn(
      `Existing install detected at ${provisionalPaths.root} (version ${existing.version}).`,
    );
    reporter.log(
      `Re-running ${pc.bold("install")} on a populated data directory is not yet supported.`,
    );
    reporter.log(
      `Use ${pc.bold("vibe-agent start")} / ${pc.bold("vibe-agent update")} instead, ` +
        `or pass ${pc.bold("--data-dir <new>")} to install into a fresh location.`,
    );
    process.exit(1);
  }

  const answers = await runPromptFlow(overrides, { dataDir: defaultDataDir });
  const paths = buildPaths(answers.dataDir);
  await ensureSkeleton(paths);

  // Resolve where the web app lives before we touch Postgres — if we
  // can't find it, fail early before downloading 30 MB of binaries.
  const web = locateWeb(answers.dataDir);
  reporter.log(
    pc.dim(`  Web app source: ${web.mode} (${web.appDir})`),
  );

  // 1) Embedded Postgres or external URL.
  let databaseUrl: string;
  let dbPassword: string | null = null;
  const usingEmbedded = answers.deploymentMode !== "custom";

  if (usingEmbedded) {
    const { password } = await reporter.step(
      `Setting up embedded Postgres on ${answers.dbListen}:${answers.dbPort}`,
      async (note) =>
        await initAndStartPostgres({
          binDir: paths.pg.bin,
          dataDir: paths.pg.data,
          port: answers.dbPort,
          listen: answers.dbListen,
          superuser: DB_USER,
          logFile: paths.pg.log,
          onProgress: note,
        }),
    );
    dbPassword = password;
    await reporter.step(`Creating ${DB_NAME} database`, async () => {
      await ensureDatabase({
        host: answers.dbListen,
        port: answers.dbPort,
        superuser: DB_USER,
        superuserPassword: password,
        database: DB_NAME,
      });
    });
    databaseUrl = buildDatabaseUrl({
      user: DB_USER,
      password,
      host: answers.dbListen,
      port: answers.dbPort,
      database: DB_NAME,
    });
  } else {
    if (!answers.externalDbUrl) {
      throw new Error("custom mode requires an external Postgres URL");
    }
    databaseUrl = answers.externalDbUrl;
  }

  // 2) Secrets.
  const authSecret = randomBytes(48).toString("base64");
  const mcpSecretKey = randomBytes(32).toString("base64");
  await reporter.step("Writing secrets.env (0600)", async () => {
    await writeSecretsEnv(paths.secretsFile, {
      DATABASE_URL: databaseUrl,
      AUTH_SECRET: authSecret,
      MCP_SECRET_KEY: mcpSecretKey,
      ...(dbPassword ? { POSTGRES_PASSWORD: dbPassword } : {}),
    });
  });

  // 3) Run migrations.
  await reporter.step("Running database migrations", async (note) => {
    await runMigrations({
      web,
      databaseUrl,
      onProgress: note,
    });
  });

  // 4) Seed admin user (if the operator asked for one).
  let adminSeedResult: {
    created: boolean;
    email: string;
    password: string;
  } | null = null;
  if (answers.adminEmail) {
    adminSeedResult = await reporter.step(
      `Seeding admin user ${answers.adminEmail}`,
      async () =>
        await seedAdminUser({
          databaseUrl,
          email: answers.adminEmail!,
          password: answers.adminPassword,
        }),
    );
  }

  // 5) Persist config now that the DB-side work succeeded.
  const config: InstallerConfig = {
    version: INSTALLER_CONFIG_VERSION,
    installedAt: new Date().toISOString(),
    dataDir: answers.dataDir,
    deploymentMode: answers.deploymentMode,
    web: { port: answers.webPort, releaseTag: null },
    postgres: {
      mode: usingEmbedded ? "embedded" : "external",
      port: usingEmbedded ? answers.dbPort : null,
      listen: usingEmbedded ? answers.dbListen : null,
      externalConfigured: !usingEmbedded,
    },
    admin: {
      email: adminSeedResult?.email ?? null,
      seeded: adminSeedResult?.created ?? false,
    },
    autostart: { enabled: answers.autostart, kind: null },
    telemetry: { enabled: false },
  };

  let autostartPlan: AutostartPlan | null = null;
  if (answers.autostart) {
    autostartPlan = await reporter.step(
      `Writing autostart unit (${process.platform === "darwin" ? "launchd" : "systemd"})`,
      async () =>
        await writeAutostartUnit({
          paths,
          nodePath: process.execPath,
          cliPath: resolveSelfCliPath(),
          dataDir: answers.dataDir,
        }),
    );
    config.autostart.kind = autostartPlan.kind;
  }
  await reporter.step(`Writing config.json`, async () => {
    await writeConfig(paths.configFile, config);
  });

  // 6) Build the web app (workspace mode only — release tarballs are
  //    pre-built). `--skip-build` short-circuits this when the operator
  //    has already built outside the installer.
  if (overrides.skipBuild) {
    reporter.warn(
      `Skipping ${pc.bold("build")} (per --skip-build). Make sure ` +
        `${pc.bold(".next/BUILD_ID")} exists before starting.`,
    );
  } else {
    await reporter.step("Building web app", async (note) => {
      try {
        await ensureWebBuilt({ web, onProgress: note });
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        throw new Error(
          `${detail}\n` +
            `  The web build failed. Make sure dependencies are installed ` +
            `(${pc.cyan("pnpm install")}) and retry, or pass ` +
            `${pc.cyan("--skip-build")} if you've already built the bundle.`,
        );
      }
    });
  }

  // 7) Start the web app (unless --skip-start).
  let webPid: number | null = null;
  if (overrides.skipStart) {
    reporter.warn(
      `Skipping web app start (per --skip-start). Run ` +
        `${pc.bold("pnpm vibe start")} when ready.`,
    );
  } else {
    webPid = await reporter.step(
      `Starting web app on port ${answers.webPort}`,
      async () =>
        await startWebApp({
          web,
          port: answers.webPort,
          databaseUrl,
          authSecret,
          mcpSecretKey,
          pidFile: paths.web.pidFile,
          logFile: paths.web.log,
        }),
    );
  }

  printSummary({
    paths,
    answers,
    config,
    webPid,
    adminSeed: adminSeedResult,
    usingEmbedded,
    autostartPlan,
  });
}

function resolveSelfCliPath(): string {
  // process.argv[1] points at the JS that's running us. In an `npx
  // vibe-agent` install that's `<npm cache>/.../dist/cli.js`. In dev
  // (`node apps/host/dist/cli.js install`) it points at the
  // already-correct path. Either way, the absolute path is safe to
  // embed in the systemd ExecStart line.
  return process.argv[1] ?? "vibe-agent";
}

async function ensureSkeleton(paths: DataPaths): Promise<void> {
  await mkdir(paths.root, { recursive: true });
  await mkdir(paths.logsDir, { recursive: true });
  await mkdir(paths.pg.root, { recursive: true });
  await mkdir(paths.web.root, { recursive: true });
  await mkdir(paths.web.releases, { recursive: true });
  await mkdir(paths.host.root, { recursive: true });
}

function printSummary(args: {
  paths: DataPaths;
  answers: InstallAnswers;
  config: InstallerConfig;
  webPid: number | null;
  adminSeed: { created: boolean; email: string; password: string } | null;
  usingEmbedded: boolean;
  autostartPlan: AutostartPlan | null;
}): void {
  const { paths, answers, webPid, adminSeed, usingEmbedded, autostartPlan } = args;
  process.stdout.write("\n");
  const header = webPid !== null
    ? pc.bold(pc.green("vibe-agent is running."))
    : pc.bold(pc.green("vibe-agent is configured."));
  process.stdout.write(`  ${header}\n\n`);
  process.stdout.write(
    webPid !== null
      ? `    ${pc.dim("web      ")}http://localhost:${answers.webPort} ${pc.dim(`(pid ${webPid})`)}\n`
      : `    ${pc.dim("web      ")}${pc.italic("not started")} (port ${answers.webPort})\n`,
  );
  if (usingEmbedded) {
    process.stdout.write(
      `    ${pc.dim("postgres ")}${answers.dbListen}:${answers.dbPort} ${pc.dim("(embedded)")}\n`,
    );
  } else {
    process.stdout.write(
      `    ${pc.dim("postgres ")}${pc.italic("external (DATABASE_URL in secrets.env)")}\n`,
    );
  }
  process.stdout.write(`    ${pc.dim("data     ")}${paths.root}\n\n`);

  if (adminSeed && adminSeed.created) {
    const banner = pc.yellow("─".repeat(60));
    process.stdout.write(`  ${banner}\n`);
    process.stdout.write(`  ${pc.bold(pc.yellow("Admin account created"))}\n`);
    process.stdout.write(`  ${banner}\n`);
    process.stdout.write(`    email     ${adminSeed.email}\n`);
    process.stdout.write(`    password  ${pc.bold(adminSeed.password)}\n`);
    process.stdout.write(
      `  ${pc.dim("Save this password now — it is not stored anywhere else.")}\n`,
    );
    process.stdout.write(`  ${banner}\n\n`);
  } else if (adminSeed) {
    process.stdout.write(
      pc.dim(`  Admin ${adminSeed.email} already existed — not modified.\n\n`),
    );
  }

  if (autostartPlan) {
    if (autostartPlan.installed) {
      process.stdout.write(
        `  ${pc.green("Autostart")} unit installed at ${pc.dim(autostartPlan.systemPath)}. ` +
          `Activate it with:\n`,
      );
    } else {
      process.stdout.write(
        `  ${pc.yellow("Autostart")} unit prepared at ${pc.dim(autostartPlan.artifactPath)}. ` +
          `Installing it requires elevated permissions — run:\n`,
      );
    }
    for (const cmd of autostartPlan.installCommands) {
      process.stdout.write(`    ${pc.cyan(cmd)}\n`);
    }
    process.stdout.write("\n");
  }

  // install.sh sets VIBE_CLI_NAME to the command it wired onto PATH (e.g.
  // `vibe`) so the manage hints match this machine; inside the workspace it
  // is unset and we fall back to `pnpm vibe`.
  const cli = process.env.VIBE_CLI_NAME?.trim() || "pnpm vibe";
  process.stdout.write(`  Manage:\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} status`)}\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} stop`)}\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} start`)}\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} logs --follow`)}\n\n`);
  process.stdout.write(
    `  Web app log: ${pc.dim(paths.web.log)}\n`,
  );
}
