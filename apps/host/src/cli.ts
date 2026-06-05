import {
  HelpRequested,
  parseInstallArgs,
  parseLifecycleArgs,
  parseLogsArgs,
  parseSubcommand,
  parseUninstallArgs,
  parseUpdateArgs,
} from "./installer/args";
import { runInstall } from "./installer/commands/install";
import { runStart } from "./installer/commands/start";
import { runStop } from "./installer/commands/stop";
import { runStatus } from "./installer/commands/status";
import { runLogs } from "./installer/commands/logs";
import { runUninstall } from "./installer/commands/uninstall";
import { runUpdate } from "./installer/commands/update";
import { cliName } from "./installer/cli-name";
import { startHostService } from "./index";

const CLI = cliName();

const USAGE = `
vibe-agent — install + run vibe-agent on this machine

Usage:
  ${CLI} <command> [options]

Commands:
  install                   Zero-config first-time setup: provisions an
                            embedded Postgres, writes config + secrets, and
                            auto-creates an admin. Use --interactive for the
                            guided prompt flow.
  start                     Start the services this install owns.
  stop                      Stop the services this install owns.
  status                    Show what's running for this install.
  update                    Pull latest code, run migrations, rebuild, restart.
  logs                      Show recent web + postgres log output.
  uninstall                 Stop services; optionally remove data dir.
  host                      Run as the host agent (legacy --api-key flow).
  -h, --help                Show this help.
  -v, --version             Print the host protocol version.

Common options:
  --data-dir <path>         Override the install data directory.

\`install\` flags:
  --port <n>                Web port (default 3000).
  --db-port <n>             Embedded Postgres port (default 54329).
  --db-listen <ip>          Postgres bind address (default 127.0.0.1).
  --postgres <embedded|external>
  --db-url <url>            DATABASE_URL when --postgres external.
  --admin-email <e>
  --admin-password <p>
  --autostart               Install OS service unit (systemd / launchd).
  --no-systemd              Skip OS service install.
  --skip-build              Skip \`next build\` (assume already built).
  --skip-start              Provision DB only; don't start the web app.
  --interactive             Run the guided prompt flow instead of defaults.
  --non-interactive         Alias of the default (no prompts; accept defaults).
  --yes, -y                 Accept defaults for unanswered prompts.

\`update\` flags:
  --skip-pull               Skip \`git pull\` (rebuild from the current tree).
  --skip-deps               Skip \`pnpm install\` even if the lockfile moved.
  --skip-migrate            Skip running Drizzle migrations.
  --skip-build              Skip the \`next build\` step.
  --force-build             Force a rebuild even when nothing appears to have changed.
  --no-restart              Don't restart the web app after rebuilding.

\`logs\` flags:
  --service <web|postgres|all>
  --follow, -f              Tail after printing the existing log.
  --tail, -n <n>            Number of lines (default 200).

\`uninstall\` flags:
  --purge                   After stopping, delete the data directory.
  --yes, -y                 Skip the confirmation prompt.

\`host\` flags (legacy, identical to the old top-level invocation):
  --api-key <key>           Per-host API key. Env fallback: VIBE_HOST_KEY.
  --web-url <url>           Web app base URL. Env fallback: VIBE_WEB_URL.
  --db-path <path>          SQLite file (default ./data/host.db).
`.trim();

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0) {
    console.log(USAGE);
    process.exit(0);
  }

  // Top-level help/version short-circuits.
  if (argv[0] === "-h" || argv[0] === "--help") {
    console.log(USAGE);
    return;
  }
  if (argv[0] === "-v" || argv[0] === "--version") {
    const { PROTOCOL_VERSION } = await import("@vibe/host-protocol");
    console.log(PROTOCOL_VERSION);
    return;
  }

  const { command, rest } = parseSubcommand(argv);

  try {
    switch (command) {
      case "install":
        await runInstall(parseInstallArgs(rest));
        return;
      case "start":
        await runStart(parseLifecycleArgs(rest));
        return;
      case "stop":
        await runStop(parseLifecycleArgs(rest));
        return;
      case "status":
        await runStatus(parseLifecycleArgs(rest));
        return;
      case "update":
        await runUpdate(parseUpdateArgs(rest));
        return;
      case "logs":
        await runLogs(parseLogsArgs(rest));
        return;
      case "uninstall":
        await runUninstall(parseUninstallArgs(rest));
        return;
      case "host":
        await runLegacyHost(rest);
        return;
      default:
        console.error(`[vibe-agent] unknown command: ${command}`);
        console.error(USAGE);
        process.exit(2);
    }
  } catch (err) {
    if (err instanceof HelpRequested) {
      console.log(USAGE);
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[vibe-agent] ${message}`);
    process.exit(1);
  }
}

async function runLegacyHost(argv: readonly string[]): Promise<void> {
  type HostArgs = {
    apiKey?: string;
    webUrl?: string;
    dbPath?: string;
  };
  const out: HostArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const inline = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const next = (): string => {
      if (inline !== undefined) return inline;
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) {
        throw new Error(`missing value for ${key}`);
      }
      i++;
      return v;
    };
    switch (key) {
      case "--api-key":
        out.apiKey = next();
        break;
      case "--web-url":
      case "--web":
        out.webUrl = next();
        break;
      case "--db-path":
        out.dbPath = next();
        break;
      default:
        throw new Error(`unknown host flag: ${arg}`);
    }
  }
  if (out.apiKey) process.env.VIBE_HOST_KEY = out.apiKey;
  if (out.webUrl) process.env.VIBE_WEB_URL = out.webUrl;
  if (out.dbPath) process.env.HOST_DB_PATH = out.dbPath;
  await startHostService({ webBaseUrl: out.webUrl });
}

void main();
