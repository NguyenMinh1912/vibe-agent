import pc from "picocolors";

import { buildPaths, resolveDataDir } from "../paths";
import { readConfig } from "../config-store";
import { stopPostgres } from "../postgres/manager";
import { createReporter } from "../reporter";

export async function runStop(overrides: { dataDir?: string }): Promise<void> {
  const reporter = createReporter();
  const paths = buildPaths(resolveDataDir(overrides.dataDir));
  const config = await readConfig(paths.configFile);
  if (!config) {
    reporter.fail(`no install detected at ${paths.root}.`);
    process.exit(1);
  }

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
