import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";

import { confirm } from "@inquirer/prompts";
import pc from "picocolors";

import { buildPaths, resolveDataDir } from "../paths";
import { readConfig } from "../config-store";
import { stopPostgres } from "../postgres/manager";
import { stopWebApp } from "../web-runner";
import { stopHostAgent } from "../host-runner";
import { uninstallAutostart } from "../autostart";
import { createReporter } from "../reporter";
import { cliName } from "../cli-name";

export type UninstallArgs = {
  dataDir?: string;
  /** Remove the entire data directory after stopping services. */
  purge?: boolean;
  /** Skip the interactive confirmation prompt. */
  yes?: boolean;
};

export async function runUninstall(args: UninstallArgs): Promise<void> {
  const reporter = createReporter();
  const paths = buildPaths(resolveDataDir(args.dataDir));
  const config = await readConfig(paths.configFile);

  if (!config) {
    reporter.warn(
      `no config.json at ${paths.root}. ` +
        `Nothing to uninstall — confirm the --data-dir is correct.`,
    );
    if (args.purge && existsSync(paths.root)) {
      const confirmed = args.yes
        ? true
        : await confirm({
            message: `Still delete ${paths.root}?`,
            default: false,
          });
      if (confirmed) {
        await rm(paths.root, { recursive: true, force: true });
        reporter.ok(`Removed ${paths.root}`);
      }
    }
    return;
  }

  if (!args.yes) {
    const confirmed = await confirm({
      message: args.purge
        ? `Stop services and ${pc.red("delete")} ${paths.root}?`
        : `Stop services at ${paths.root}? Data dir will be left in place.`,
      default: false,
    });
    if (!confirmed) {
      reporter.warn("aborted");
      return;
    }
  }

  // Order: host daemon, then web (drops DB connections cleanly), then postgres.
  if (config.host.local) {
    await reporter.step("Stopping local host agent", async (note) => {
      await stopHostAgent({ pidFile: paths.host.pidFile, onProgress: note });
    });
  }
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
  }

  if (config.autostart.enabled) {
    const removed = await uninstallAutostart({ paths });
    if (removed?.removed) {
      reporter.ok(`Removed autostart unit`);
      if (removed.commands.length > 0) {
        reporter.log(`  Run to finish reload:`);
        for (const c of removed.commands)
          reporter.log(`    ${pc.cyan(c)}`);
      }
    } else if (removed) {
      reporter.warn(`Autostart unit still installed — run these as root:`);
      for (const c of removed.commands)
        reporter.log(`    ${pc.cyan(c)}`);
    }
  }

  if (args.purge) {
    await reporter.step(`Removing data directory ${paths.root}`, async () => {
      await rm(paths.root, { recursive: true, force: true });
    });
  } else {
    const cli = cliName();
    reporter.log(
      `\n  ${pc.dim("Data directory left in place:")} ${paths.root}\n` +
        `  ${pc.dim("To wipe it: ")} ${pc.cyan(`${cli} uninstall --purge --yes`)}\n`,
    );
  }
}
