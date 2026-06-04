import {
  confirm,
  input,
  password as passwordPrompt,
  select,
} from "@inquirer/prompts";
import pc from "picocolors";

import { findFreePort, isPortFree, isValidPort } from "./ports";

export type DeploymentMode = "standalone" | "split-host" | "custom";

export type InstallAnswers = {
  dataDir: string;
  webPort: number;
  dbPort: number;
  dbListen: string;
  deploymentMode: DeploymentMode;
  externalDbUrl: string | null;
  adminEmail: string | null;
  adminPassword: string | null;
  autostart: boolean;
};

export type InstallFlagOverrides = {
  dataDir?: string;
  port?: number;
  dbPort?: number;
  dbListen?: string;
  postgresMode?: "embedded" | "external";
  dbUrl?: string;
  adminEmail?: string;
  adminPassword?: string;
  noSystemd?: boolean;
  /** Opt into the systemd / launchd unit non-interactively. */
  autostart?: boolean;
  yes?: boolean;
  nonInteractive?: boolean;
  /**
   * Opt into the guided prompt flow. When false (the default) install
   * runs zero-config: no prompts, all defaults accepted, ports auto-picked,
   * and an admin user is auto-provisioned.
   */
  interactive?: boolean;
  /** Skip the `next build` step. Use when the bundle is already built. */
  skipBuild?: boolean;
  /** Skip starting the web app at the end of install (DB + config only). */
  skipStart?: boolean;
};

const DEFAULTS: {
  webPort: number;
  dbPort: number;
  dbListen: string;
} = {
  webPort: 3000,
  dbPort: 54329,
  dbListen: "127.0.0.1",
};

/** Email used for the auto-provisioned admin in the zero-config flow. */
const DEFAULT_ADMIN_EMAIL = "admin@vibe-agent.local";

/**
 * Drives the interactive install flow. CLI flags pre-fill any prompt;
 * with `--non-interactive` we error if any required answer is missing.
 */
export async function runPromptFlow(
  overrides: InstallFlagOverrides,
  defaults: { dataDir: string },
): Promise<InstallAnswers> {
  // Zero-config by default: no prompts, every default accepted, ports
  // auto-picked. `--interactive` opts into the guided flow. `--non-interactive`
  // / `--yes` remain accepted as explicit aliases of the default.
  const interactive = overrides.interactive ?? false;
  const ni = !interactive;
  const accept = !interactive;

  const dataDir = await resolveValue({
    name: "data directory",
    flagValue: overrides.dataDir,
    defaultValue: defaults.dataDir,
    ni,
    accept,
    prompt: () =>
      input({
        message: "Where should vibe-agent store its data?",
        default: defaults.dataDir,
      }),
  });

  const webPort = await resolvePort({
    label: "web app",
    flagValue: overrides.port,
    defaultPort: DEFAULTS.webPort,
    ni,
    accept,
  });

  const deploymentMode = (await resolveValue({
    name: "deployment mode",
    flagValue: undefined,
    defaultValue: "standalone" as DeploymentMode,
    ni,
    accept,
    prompt: () =>
      select<DeploymentMode>({
        message: "Deployment mode:",
        default: "standalone",
        choices: [
          {
            name: "Standalone     — single process, embedded Postgres (recommended)",
            value: "standalone",
          },
          {
            name: "Split host/web — pair this machine as a host agent only",
            value: "split-host",
          },
          {
            name: "Custom         — bring your own Postgres + advanced options",
            value: "custom",
          },
        ],
      }),
  })) as DeploymentMode;

  let dbPort = DEFAULTS.dbPort;
  let dbListen = overrides.dbListen ?? DEFAULTS.dbListen;
  let externalDbUrl: string | null = null;
  const postgresMode =
    overrides.postgresMode ??
    (deploymentMode === "custom" ? "external" : "embedded");

  if (postgresMode === "embedded") {
    dbPort = await resolvePort({
      label: "embedded Postgres",
      flagValue: overrides.dbPort,
      defaultPort: DEFAULTS.dbPort,
      ni,
      accept,
      excludes: [webPort],
    });
  } else {
    externalDbUrl = await resolveValue({
      name: "external Postgres URL",
      flagValue: overrides.dbUrl,
      defaultValue: "",
      ni,
      accept,
      prompt: () =>
        input({
          message: "Postgres URL (DATABASE_URL):",
          validate: (raw) =>
            raw.startsWith("postgres://") || raw.startsWith("postgresql://")
              ? true
              : "URL must start with postgres:// or postgresql://",
        }),
    });
  }

  let adminEmail: string | null = null;
  let adminPassword: string | null = null;
  if (interactive) {
    const wantsAdmin =
      overrides.adminEmail || overrides.adminPassword
        ? true
        : await confirm({
            message: "Create the first admin user now?",
            default: true,
          });
    if (wantsAdmin) {
      adminEmail = await resolveValue({
        name: "admin email",
        flagValue: overrides.adminEmail,
        defaultValue: "",
        ni,
        accept: false,
        prompt: () =>
          input({
            message: "Admin email:",
            validate: (raw) =>
              /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) || "must look like an email",
          }),
      });
      adminPassword = await resolveValue({
        name: "admin password",
        flagValue: overrides.adminPassword,
        defaultValue: "",
        ni,
        accept: false,
        prompt: () =>
          passwordPrompt({
            message: "Admin password (≥ 12 chars):",
            validate: (raw) =>
              raw.length >= 12 || "must be at least 12 characters",
          }),
      });
    }
  } else {
    // Zero-config: always provision an admin so the user can log in
    // immediately. A null password makes seedAdminUser generate one and
    // return it, which the installer prints once.
    adminEmail = overrides.adminEmail ?? DEFAULT_ADMIN_EMAIL;
    adminPassword = overrides.adminPassword ?? null;
  }

  const autostart = await resolveAutostart({ overrides, ni, accept });

  return {
    dataDir,
    webPort,
    dbPort,
    dbListen,
    deploymentMode,
    externalDbUrl,
    adminEmail,
    adminPassword,
    autostart,
  };
}

async function resolveAutostart(args: {
  overrides: InstallFlagOverrides;
  ni: boolean;
  accept: boolean;
}): Promise<boolean> {
  if (args.overrides.noSystemd) return false;
  if (process.platform !== "linux" && process.platform !== "darwin") {
    return false;
  }
  if (args.overrides.autostart === true) return true;
  if (args.ni) return false;
  return await confirm({
    message:
      process.platform === "darwin"
        ? "Install launchd plist so vibe-agent starts on login?"
        : "Install systemd unit so vibe-agent starts on boot?",
    default: false,
  });
}

async function resolveValue<T>(args: {
  name: string;
  flagValue: T | undefined;
  defaultValue: T;
  ni: boolean;
  accept: boolean;
  prompt: () => Promise<T>;
}): Promise<T> {
  if (args.flagValue !== undefined && args.flagValue !== null && args.flagValue !== "")
    return args.flagValue;
  if (args.ni) {
    if (args.accept) return args.defaultValue;
    throw new Error(
      `--non-interactive requires a value for ${args.name} ` +
        `(pass the corresponding flag or add --yes to accept the default)`,
    );
  }
  return await args.prompt();
}

async function resolvePort(args: {
  label: string;
  flagValue: number | undefined;
  defaultPort: number;
  ni: boolean;
  accept: boolean;
  excludes?: number[];
}): Promise<number> {
  // Flag wins, but is still range/conflict-checked.
  if (typeof args.flagValue === "number") {
    if (!isValidPort(args.flagValue)) {
      throw new Error(
        `--${args.label === "web app" ? "port" : "db-port"} must be 1024–65535`,
      );
    }
    if (args.excludes?.includes(args.flagValue)) {
      throw new Error(
        `${args.label} port collides with another vibe-agent port (${args.flagValue})`,
      );
    }
    if (!(await isPortFree(args.flagValue))) {
      throw new Error(
        `${args.label} port ${args.flagValue} is already in use on 127.0.0.1`,
      );
    }
    return args.flagValue;
  }
  if (args.ni) {
    if (!args.accept) {
      throw new Error(
        `--non-interactive requires a port for the ${args.label} ` +
          `(pass the corresponding flag or add --yes to accept the default)`,
      );
    }
    const free = (await isPortFree(args.defaultPort))
      ? args.defaultPort
      : await findFreePort(args.defaultPort, { excludes: args.excludes });
    if (free === null) {
      throw new Error(
        `no free port near ${args.defaultPort} for ${args.label} — pass an explicit value`,
      );
    }
    return free;
  }

  let suggested = args.defaultPort;
  if (
    !(await isPortFree(suggested)) ||
    (args.excludes?.includes(suggested) ?? false)
  ) {
    const free = await findFreePort(suggested + 1, {
      excludes: args.excludes,
    });
    if (free !== null) suggested = free;
  }

  while (true) {
    const raw = await input({
      message: `Which port should the ${args.label} listen on?`,
      default: String(suggested),
      validate: (value) => {
        const n = Number.parseInt(value, 10);
        if (!isValidPort(n)) return "must be an integer 1024–65535";
        if (args.excludes?.includes(n))
          return `port ${n} is already used by another vibe-agent service`;
        return true;
      },
    });
    const n = Number.parseInt(raw, 10);
    if (await isPortFree(n)) return n;
    process.stdout.write(
      pc.yellow(`! port ${n} is currently in use on 127.0.0.1`) + "\n",
    );
    suggested = (await findFreePort(n + 1, { excludes: args.excludes })) ?? n;
  }
}
