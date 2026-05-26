import { mkdir } from "node:fs/promises";
import { randomBytes } from "node:crypto";

import pc from "picocolors";

import {
  buildPaths,
  resolveDataDir,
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

const DB_USER = "vibe";
const DB_NAME = "vibe_agent";

export async function runInstall(overrides: InstallFlagOverrides): Promise<void> {
  const reporter = createReporter();
  reporter.log(
    `${pc.bold(pc.cyan("vibe-agent installer"))} — setting up vibe-agent on this machine\n`,
  );

  const defaultDataDir = resolveDataDir(overrides.dataDir);
  const provisionalPaths = buildPaths(defaultDataDir);

  const existing = await maybeReadExistingConfig(provisionalPaths.configFile);
  if (existing) {
    reporter.warn(
      `Existing install detected at ${provisionalPaths.root} (version ${existing.version}).`,
    );
    reporter.log(
      `Re-running ${pc.bold("install")} on a populated data directory is not yet supported.`,
    );
    reporter.log(
      `Use ${pc.bold("vibe-agent start")} / ${pc.bold("vibe-agent upgrade")} instead, ` +
        `or pass ${pc.bold("--data-dir <new>")} to install into a fresh location.`,
    );
    process.exit(1);
  }

  const answers = await runPromptFlow(overrides, { dataDir: defaultDataDir });
  const paths = buildPaths(answers.dataDir);
  await ensureSkeleton(paths);

  // Embedded Postgres setup (skipped in custom/external mode).
  let databaseUrl: string;
  let dbPassword: string | null = null;
  if (
    answers.deploymentMode === "custom" ||
    (overrides.postgresMode === "external" && answers.externalDbUrl)
  ) {
    if (!answers.externalDbUrl) {
      throw new Error("custom mode requires an external Postgres URL");
    }
    databaseUrl = answers.externalDbUrl;
  } else {
    const { password } = await reporter.step(
      `Setting up embedded Postgres on ${answers.dbListen}:${answers.dbPort}`,
      async (note) => {
        return await initAndStartPostgres({
          binDir: paths.pg.bin,
          dataDir: paths.pg.data,
          port: answers.dbPort,
          listen: answers.dbListen,
          superuser: DB_USER,
          logFile: paths.pg.log,
          onProgress: note,
        });
      },
    );
    dbPassword = password;
    await reporter.step("Creating vibe_agent database", async () => {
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
  }

  // Generate web-app secrets.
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

  const config: InstallerConfig = {
    version: INSTALLER_CONFIG_VERSION,
    installedAt: new Date().toISOString(),
    dataDir: answers.dataDir,
    deploymentMode: answers.deploymentMode,
    web: { port: answers.webPort, releaseTag: null },
    postgres: {
      mode:
        answers.deploymentMode === "custom" ? "external" : "embedded",
      port:
        answers.deploymentMode === "custom" ? null : answers.dbPort,
      listen:
        answers.deploymentMode === "custom" ? null : answers.dbListen,
      externalConfigured: answers.deploymentMode === "custom",
    },
    admin: {
      email: answers.adminEmail,
      seeded: false,
    },
    autostart: { enabled: answers.autostart, kind: null },
    telemetry: { enabled: false },
  };

  await reporter.step(`Writing config.json`, async () => {
    await writeConfig(paths.configFile, config);
  });

  printSummary({
    paths,
    answers,
    config,
    extras: {
      hasEmbeddedPg: config.postgres.mode === "embedded",
    },
  });
}

async function maybeReadExistingConfig(
  configFile: string,
): Promise<InstallerConfig | null> {
  try {
    return await readConfig(configFile);
  } catch (err) {
    throw new Error(
      `failed to read existing config at ${configFile}: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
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
  extras: { hasEmbeddedPg: boolean };
}): void {
  const { paths, answers, extras } = args;
  process.stdout.write("\n");
  process.stdout.write(`  ${pc.bold(pc.green("vibe-agent is configured."))}\n\n`);
  process.stdout.write(
    `    ${pc.dim("web      ")}http://localhost:${answers.webPort}\n`,
  );
  if (extras.hasEmbeddedPg) {
    process.stdout.write(
      `    ${pc.dim("postgres ")}${answers.dbListen}:${answers.dbPort} ${pc.dim("(embedded)")}\n`,
    );
  } else {
    process.stdout.write(
      `    ${pc.dim("postgres ")}${pc.italic("external (DATABASE_URL in secrets.env)")}\n`,
    );
  }
  process.stdout.write(`    ${pc.dim("data     ")}${paths.root}\n\n`);
  process.stdout.write(`  Manage:\n`);
  process.stdout.write(`    ${pc.cyan("npx vibe-agent start")}\n`);
  process.stdout.write(`    ${pc.cyan("npx vibe-agent status")}\n`);
  process.stdout.write(`    ${pc.cyan("npx vibe-agent stop")}\n\n`);
  process.stdout.write(
    `  ${pc.yellow("Note:")} the web app bundle isn't fetched yet — that lands ` +
      `in the next installer phase. The Postgres cluster you just provisioned is\n` +
      `  fully usable: DATABASE_URL is in ${pc.bold(paths.secretsFile)}.\n`,
  );
}
