import { mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";

import pc from "picocolors";

import {
  buildPaths,
  resolveDataDir,
  resolveSelfCliPath,
  type DataPaths,
} from "../paths";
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
import { cliName } from "../cli-name";
import { locateWeb } from "../web-locator";
import { runMigrations } from "../migrate";
import { seedAdminUser } from "../admin-seed";
import { startWebApp } from "../web-runner";
import { ensureWebBuilt } from "../web-build";
import { writeAutostartUnit, type AutostartPlan } from "../autostart";
import { checkPrerequisites, summarisePrereqs } from "../prerequisites";
import { startHostAgent } from "../host-runner";
import {
  generateHostKey,
  seedLocalHost,
  waitForHostConnected,
  type GeneratedHostKey,
} from "../host-seed";

const DB_USER = "vibe";
const DB_NAME = "vibe_agent";

export async function runInstall(overrides: InstallFlagOverrides): Promise<void> {
  const reporter = createReporter();
  const cli = cliName();
  reporter.log(
    `${pc.bold(pc.cyan(`${cli} installer`))} — setting up ${cli} on this machine\n`,
  );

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
      `Use ${pc.bold(`${cli} start`)} / ${pc.bold(`${cli} update`)} instead, ` +
        `or pass ${pc.bold("--data-dir <new>")} to install into a fresh location.`,
    );
    process.exit(1);
  }

  const answers = await runPromptFlow(overrides, { dataDir: defaultDataDir });
  const paths = buildPaths(answers.dataDir);
  await ensureSkeleton(paths);

  // VIBE-362: pair-mode-by-default. When we have an admin to own it, this
  // install auto-provisions a "local" host and runs a paired host daemon
  // so the app works out of the box without manual pairing — and the web
  // app runs with VIBE_IN_PROCESS_HOST=false (the single supported method).
  // Without an admin (interactive install that declined one) there's no
  // owner for the host, so we leave the legacy in-process default in place.
  const provisionLocalHost = Boolean(answers.adminEmail);
  const localHostKey: GeneratedHostKey | null = provisionLocalHost
    ? generateHostKey()
    : null;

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

  // Gate on prerequisites now that we know how this install will actually run:
  // a prebuilt release needs no pnpm, and an external DB needs no unzip/tar-xz.
  const prereqs = await checkPrerequisites({
    webMode: web.mode,
    needEmbeddedPostgres: usingEmbedded,
  });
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
      // The paired host daemon reads this on start; written now so a later
      // `vibe-agent start` can bring the daemon up even after --skip-start.
      ...(localHostKey ? { VIBE_HOST_KEY: localHostKey.plaintext } : {}),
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

  // 4b) Provision the auto-paired "local" host (VIBE-362). Owned by the
  //     admin seeded above; selected as their active host so requests route
  //     to the paired daemon instead of the in-process fallback.
  let localHostId: string | null = null;
  if (provisionLocalHost && localHostKey && answers.adminEmail) {
    const seed = await reporter.step(
      `Provisioning local host`,
      async () =>
        await seedLocalHost({
          databaseUrl,
          ownerEmail: answers.adminEmail!,
          key: localHostKey,
        }),
    );
    localHostId = seed.hostId;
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
    host: { local: localHostId !== null, id: localHostId },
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
        `${pc.bold(`${cliName()} start`)} when ready.`,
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
          // Pair mode is the supported method when we provisioned a local
          // host — turn off the in-process fallback so routes use the host
          // daemon and the /hosts UI is reachable (VIBE-362).
          extraEnv: localHostId ? { VIBE_IN_PROCESS_HOST: "false" } : undefined,
        }),
    );

    // Web is HTTP-ready (startWebApp waited) — now bring up the paired host
    // daemon and confirm its WS handshake landed.
    if (localHostId && localHostKey) {
      const connected = await reporter.step(
        "Starting local host agent",
        async (note) => {
          const pid = await startHostAgent({
            nodePath: process.execPath,
            cliPath: resolveSelfCliPath(),
            hostKey: localHostKey.plaintext,
            webUrl: `http://localhost:${answers.webPort}`,
            dbPath: paths.host.dbFile,
            pidFile: paths.host.pidFile,
            logFile: paths.host.log,
          });
          note(`pid ${pid}; waiting for connection…`);
          return await waitForHostConnected({
            databaseUrl,
            hostId: localHostId!,
          });
        },
      );
      if (!connected) {
        reporter.warn(
          `Local host did not connect yet — it will keep retrying. ` +
            `Check ${paths.host.log} if it stays disconnected.`,
        );
      }
    }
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
  const { paths, answers, config, webPid, adminSeed, usingEmbedded, autostartPlan } =
    args;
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
  if (config.host.local) {
    const hostState =
      webPid !== null
        ? `${pc.dim("local")} ${pc.dim("(paired)")}`
        : `${pc.dim("local")} ${pc.italic("(not started)")}`;
    process.stdout.write(`    ${pc.dim("host     ")}${hostState}\n`);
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

  const cli = cliName();
  process.stdout.write(`  Manage:\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} status`)}\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} stop`)}\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} start`)}\n`);
  process.stdout.write(`    ${pc.cyan(`${cli} logs --follow`)}\n\n`);
  process.stdout.write(
    `  Web app log: ${pc.dim(paths.web.log)}\n`,
  );
}
