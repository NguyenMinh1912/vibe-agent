import { existsSync } from "node:fs";
import pc from "picocolors";

import { buildPaths, resolveDataDir, resolveSelfCliPath } from "../paths";
import { readConfig, readSecretsEnv } from "../config-store";
import {
  initAndStartPostgres,
  isClusterInitialised,
  readPidFile,
} from "../postgres/manager";
import { createReporter } from "../reporter";
import { cliName } from "../cli-name";
import { locateWeb } from "../web-locator";
import { getWebStatus, startWebApp } from "../web-runner";
import { getHostStatus, startHostAgent } from "../host-runner";
import { ensureWebBuilt } from "../web-build";

export async function runStart(overrides: {
  dataDir?: string;
}): Promise<void> {
  const reporter = createReporter();
  const paths = buildPaths(resolveDataDir(overrides.dataDir));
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

  if (
    config.postgres.mode === "embedded" &&
    config.postgres.port !== null &&
    config.postgres.listen !== null
  ) {
    const alreadyRunning = existsSync(`${paths.pg.data}/postmaster.pid`);
    if (alreadyRunning) {
      const pid = await readPidFile(paths.pg.data).catch(() => 0);
      reporter.ok(
        `Postgres already running (pid ${pid}, ` +
          `${config.postgres.listen}:${config.postgres.port})`,
      );
    } else {
      if (!(await isClusterInitialised(paths.pg.data))) {
        reporter.fail(
          `cluster data dir ${paths.pg.data} not initialised — re-run install`,
        );
        process.exit(1);
      }
      await reporter.step(
        `Starting Postgres on ${config.postgres.listen}:${config.postgres.port}`,
        async (note) => {
          await initAndStartPostgres({
            binDir: paths.pg.bin,
            dataDir: paths.pg.data,
            port: config.postgres.port!,
            listen: config.postgres.listen!,
            logFile: paths.pg.log,
            onProgress: note,
            // Cluster is already initialised — initAndStartPostgres
            // skips the init branch when it sees PG_VERSION present, so
            // the password value is unused.
            password: "ignored-existing-cluster",
          });
        },
      );
    }
  }

  // Pair mode (VIBE-362): when this install owns a local host, the web app
  // runs with the in-process fallback off and a host daemon alongside it.
  const pairMode = config.host.local;

  const webStatus = await getWebStatus(paths.web.pidFile);
  if (webStatus.running) {
    reporter.ok(`Web app already running (pid ${webStatus.pid})`);
  } else {
    const web = locateWeb(paths.root);
    await reporter.step("Ensuring web app build is up to date", async (note) => {
      await ensureWebBuilt({ web, onProgress: note });
    });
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
    reporter.ok(`Web app started (pid ${pid})`);
  }

  if (pairMode) {
    if (!secrets.VIBE_HOST_KEY) {
      reporter.warn(
        `config marks a local host but secrets.env has no VIBE_HOST_KEY — ` +
          `skipping host agent. Re-run ${pc.bold(`${cliName()} install`)} to repair.`,
      );
    } else {
      const hostStatus = await getHostStatus(paths.host.pidFile);
      if (hostStatus.running) {
        reporter.ok(`Local host agent already running (pid ${hostStatus.pid})`);
      } else {
        const pid = await reporter.step("Starting local host agent", async () =>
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
        reporter.ok(`Local host agent started (pid ${pid})`);
      }
    }
  }

  reporter.log(
    `\n  vibe-agent is up: ${pc.cyan(`http://localhost:${config.web.port}`)}\n`,
  );
}
