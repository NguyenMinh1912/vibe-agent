import { existsSync } from "node:fs";
import pc from "picocolors";

import { buildPaths, resolveDataDir } from "../paths";
import { readConfig, readSecretsEnv } from "../config-store";
import {
  initAndStartPostgres,
  isClusterInitialised,
  readPidFile,
} from "../postgres/manager";
import { createReporter } from "../reporter";

export async function runStart(overrides: {
  dataDir?: string;
}): Promise<void> {
  const reporter = createReporter();
  const paths = buildPaths(resolveDataDir(overrides.dataDir));
  const config = await readConfig(paths.configFile);
  if (!config) {
    reporter.fail(
      `no install detected at ${paths.root}. Run ` +
        `${pc.bold("npx vibe-agent install")} first.`,
    );
    process.exit(1);
  }
  const secrets = await readSecretsEnv(paths.secretsFile);
  if (!secrets || !secrets.DATABASE_URL) {
    reporter.fail(`secrets.env missing or DATABASE_URL not set`);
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
            // Cluster is already initialised, so no password needed —
            // initAndStartPostgres skips the init branch when it detects
            // PG_VERSION already present.
            password: "ignored-existing-cluster",
          });
        },
      );
    }
  }

  reporter.log(
    `\n  ${pc.bold("vibe-agent")} services started.\n` +
      `  Web app boot is wired up in the next installer phase — for now ` +
      `start it yourself:\n    DATABASE_URL=... pnpm --filter @vibe/web start\n`,
  );
}
