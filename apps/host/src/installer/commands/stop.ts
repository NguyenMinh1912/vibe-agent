import pc from "picocolors";

import { buildPaths, resolveDataDir } from "../paths";
import { readConfig } from "../config-store";
import { stopPostgres } from "../postgres/manager";
import { createReporter } from "../reporter";
import { stopWebApp } from "../web-runner";

export async function runStop(overrides: { dataDir?: string }): Promise<void> {
  const reporter = createReporter();
  const paths = buildPaths(resolveDataDir(overrides.dataDir));
  const config = await readConfig(paths.configFile);
  if (!config) {
    reporter.fail(`no install detected at ${paths.root}.`);
    process.exit(1);
  }

  // Web first so it cleanly drops its DB connection pool before pg
  // goes away.
  await reporter.step("Stopping web app", async (note) => {
    await stopWebApp({ pidFile: paths.web.pidFile, onProgress: note });
  });

  if (config.postgres.mode === "embedded") {
    await reporter.step("Stopping Postgres", async (note) => {
      await stopPostgres({
        binDir: paths.pg.bin,
        dataDir: paths.pg.data,
        onProgress: note,
      });
    });
  } else {
    reporter.log(pc.dim("external Postgres — leaving it alone"));
  }
}
