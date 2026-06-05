import { existsSync } from "node:fs";
import pc from "picocolors";

import { buildPaths, resolveDataDir } from "../paths";
import { readConfig } from "../config-store";
import { readPidFile } from "../postgres/manager";
import { getWebStatus } from "../web-runner";
import { getHostStatus } from "../host-runner";
import { cliName } from "../cli-name";

export async function runStatus(overrides: {
  dataDir?: string;
}): Promise<void> {
  const paths = buildPaths(resolveDataDir(overrides.dataDir));
  const config = await readConfig(paths.configFile);
  if (!config) {
    process.stdout.write(
      `${pc.red("✗")} no install at ${paths.root} (run ${pc.bold(`${cliName()} install`)})\n`,
    );
    process.exit(1);
  }

  process.stdout.write(`${pc.bold("vibe-agent")} status\n`);
  process.stdout.write(`  data dir         ${paths.root}\n`);
  process.stdout.write(
    `  deployment mode  ${pc.cyan(config.deploymentMode)}\n`,
  );

  const webStatus = await getWebStatus(paths.web.pidFile);
  if (webStatus.running) {
    process.stdout.write(
      `  web              ${pc.green("running")} pid=${webStatus.pid} ` +
        `${pc.cyan(`http://localhost:${config.web.port}`)}\n`,
    );
  } else if (webStatus.pid !== null) {
    process.stdout.write(
      `  web              ${pc.yellow("stale pid")} ${webStatus.pid} (was port ${config.web.port})\n`,
    );
  } else {
    process.stdout.write(
      `  web              ${pc.yellow("stopped")} (port ${config.web.port})\n`,
    );
  }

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

  if (config.host.local) {
    const hostStatus = await getHostStatus(paths.host.pidFile);
    if (hostStatus.running) {
      process.stdout.write(
        `  host             ${pc.green("running")} pid=${hostStatus.pid} ${pc.dim("(local, paired)")}\n`,
      );
    } else if (hostStatus.pid !== null) {
      process.stdout.write(
        `  host             ${pc.yellow("stale pid")} ${hostStatus.pid} ${pc.dim("(local)")}\n`,
      );
    } else {
      process.stdout.write(
        `  host             ${pc.yellow("stopped")} ${pc.dim("(local)")}\n`,
      );
    }
  }

  if (config.admin.email) {
    process.stdout.write(
      `  admin            ${config.admin.email} ` +
        `${config.admin.seeded ? pc.green("(seeded)") : pc.yellow("(not seeded)")}\n`,
    );
  }
  process.stdout.write(`  autostart        ${config.autostart.enabled}\n`);
}
