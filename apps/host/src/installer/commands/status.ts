import { existsSync } from "node:fs";
import pc from "picocolors";

import { buildPaths, resolveDataDir } from "../paths";
import { readConfig } from "../config-store";
import { readPidFile } from "../postgres/manager";

export async function runStatus(overrides: {
  dataDir?: string;
}): Promise<void> {
  const paths = buildPaths(resolveDataDir(overrides.dataDir));
  const config = await readConfig(paths.configFile);
  if (!config) {
    process.stdout.write(
      `${pc.red("✗")} no install at ${paths.root} (run ${pc.bold("npx vibe-agent install")})\n`,
    );
    process.exit(1);
  }

  process.stdout.write(`${pc.bold("vibe-agent")} status\n`);
  process.stdout.write(`  data dir         ${paths.root}\n`);
  process.stdout.write(
    `  deployment mode  ${pc.cyan(config.deploymentMode)}\n`,
  );
  process.stdout.write(
    `  web port         ${pc.cyan(String(config.web.port))} ${pc.dim("(release: " + (config.web.releaseTag ?? "not fetched") + ")")}\n`,
  );

  if (config.postgres.mode === "embedded") {
    const pidFile = `${paths.pg.data}/postmaster.pid`;
    if (existsSync(pidFile)) {
      const pid = await readPidFile(paths.pg.data).catch(() => 0);
      process.stdout.write(
        `  postgres         ${pc.green("running")} pid=${pid} ` +
          `${config.postgres.listen}:${config.postgres.port}\n`,
      );
    } else {
      process.stdout.write(
        `  postgres         ${pc.yellow("stopped")} ` +
          `${config.postgres.listen}:${config.postgres.port} ${pc.dim("(embedded)")}\n`,
      );
    }
  } else {
    process.stdout.write(`  postgres         ${pc.dim("external")}\n`);
  }

  if (config.admin.email) {
    process.stdout.write(
      `  admin            ${config.admin.email} ` +
        `${config.admin.seeded ? pc.green("(seeded)") : pc.yellow("(not yet seeded)")}\n`,
    );
  }
  process.stdout.write(`  autostart        ${config.autostart.enabled}\n`);
}
