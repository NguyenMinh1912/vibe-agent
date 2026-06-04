import type { InstallFlagOverrides } from "./prompts";

export type SubcommandArgs = {
  command: string;
  /** All args after the subcommand. Empty when bare `vibe-agent` was invoked. */
  rest: string[];
};

export function parseSubcommand(argv: readonly string[]): SubcommandArgs {
  if (argv.length === 0) return { command: "", rest: [] };
  const first = argv[0]!;
  if (first.startsWith("-")) {
    // Legacy invocation: `vibe-agent --api-key ...`. Route to `host`.
    return { command: "host", rest: [...argv] };
  }
  return { command: first, rest: argv.slice(1) };
}

export type CommonFlags = {
  dataDir?: string;
};

export type InstallParsedArgs = CommonFlags & InstallFlagOverrides;

/**
 * Sentinel thrown by every subcommand parser when the user passes
 * `--help` / `-h`. The dispatcher catches it and prints subcommand
 * usage instead of treating it as a bad flag.
 */
export class HelpRequested extends Error {
  constructor(public readonly command: string) {
    super(`help requested for ${command}`);
  }
}

export function parseInstallArgs(argv: readonly string[]): InstallParsedArgs {
  const out: InstallParsedArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const inlineVal = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const next = (): string => {
      if (inlineVal !== undefined) return inlineVal;
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) {
        throw new Error(`missing value for ${key}`);
      }
      i++;
      return v;
    };

    if (key === "--help" || key === "-h") {
      throw new HelpRequested("install");
    }

    switch (key) {
      case "--data-dir":
        out.dataDir = next();
        break;
      case "--port":
        out.port = parseIntFlag(key, next());
        break;
      case "--db-port":
        out.dbPort = parseIntFlag(key, next());
        break;
      case "--db-listen":
        out.dbListen = next();
        break;
      case "--postgres":
        out.postgresMode = parseEnum(key, next(), [
          "embedded",
          "external",
        ] as const);
        break;
      case "--db-url":
        out.dbUrl = next();
        break;
      case "--admin-email":
        out.adminEmail = next();
        break;
      case "--admin-password":
        out.adminPassword = next();
        break;
      case "--no-systemd":
        out.noSystemd = true;
        break;
      case "--autostart":
        out.autostart = true;
        break;
      case "--non-interactive":
        out.nonInteractive = true;
        break;
      case "--interactive":
        out.interactive = true;
        break;
      case "--skip-build":
        out.skipBuild = true;
        break;
      case "--skip-start":
        out.skipStart = true;
        break;
      case "--yes":
      case "-y":
        out.yes = true;
        break;
      default:
        throw new Error(`unknown flag: ${arg}`);
    }
  }
  if (out.interactive && out.nonInteractive) {
    throw new Error("--interactive and --non-interactive cannot be combined");
  }
  return out;
}

export function parseLifecycleArgs(argv: readonly string[]): CommonFlags {
  const out: CommonFlags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const inlineVal = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const next = (): string => {
      if (inlineVal !== undefined) return inlineVal;
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) {
        throw new Error(`missing value for ${key}`);
      }
      i++;
      return v;
    };
    if (key === "--help" || key === "-h") {
      throw new HelpRequested("lifecycle");
    }
    if (key === "--data-dir") {
      out.dataDir = next();
    } else {
      throw new Error(`unknown flag: ${arg}`);
    }
  }
  return out;
}

export type UpdateParsedArgs = CommonFlags & {
  skipPull?: boolean;
  skipDeps?: boolean;
  skipMigrate?: boolean;
  skipBuild?: boolean;
  forceBuild?: boolean;
  noRestart?: boolean;
};

export function parseUpdateArgs(argv: readonly string[]): UpdateParsedArgs {
  const out: UpdateParsedArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const inlineVal = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const next = (): string => {
      if (inlineVal !== undefined) return inlineVal;
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) {
        throw new Error(`missing value for ${key}`);
      }
      i++;
      return v;
    };
    if (key === "--help" || key === "-h") {
      throw new HelpRequested("update");
    }
    switch (key) {
      case "--data-dir":
        out.dataDir = next();
        break;
      case "--skip-pull":
        out.skipPull = true;
        break;
      case "--skip-deps":
        out.skipDeps = true;
        break;
      case "--skip-migrate":
        out.skipMigrate = true;
        break;
      case "--skip-build":
        out.skipBuild = true;
        break;
      case "--force-build":
        out.forceBuild = true;
        break;
      case "--no-restart":
        out.noRestart = true;
        break;
      default:
        throw new Error(`unknown flag: ${arg}`);
    }
  }
  return out;
}

export type LogsParsedArgs = CommonFlags & {
  service?: "web" | "postgres" | "all";
  follow?: boolean;
  tail?: number;
};

export function parseLogsArgs(argv: readonly string[]): LogsParsedArgs {
  const out: LogsParsedArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const inlineVal = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const next = (): string => {
      if (inlineVal !== undefined) return inlineVal;
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) {
        throw new Error(`missing value for ${key}`);
      }
      i++;
      return v;
    };
    if (key === "--help" || key === "-h") {
      throw new HelpRequested("logs");
    }
    switch (key) {
      case "--data-dir":
        out.dataDir = next();
        break;
      case "--service":
        out.service = parseEnum(key, next(), ["web", "postgres", "all"] as const);
        break;
      case "--follow":
      case "-f":
        out.follow = true;
        break;
      case "--tail":
      case "-n":
        out.tail = parseIntFlag(key, next());
        break;
      default:
        throw new Error(`unknown flag: ${arg}`);
    }
  }
  return out;
}

export type UninstallParsedArgs = CommonFlags & {
  purge?: boolean;
  yes?: boolean;
};

export function parseUninstallArgs(argv: readonly string[]): UninstallParsedArgs {
  const out: UninstallParsedArgs = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    const eq = arg.indexOf("=");
    const key = eq >= 0 ? arg.slice(0, eq) : arg;
    const inlineVal = eq >= 0 ? arg.slice(eq + 1) : undefined;
    const next = (): string => {
      if (inlineVal !== undefined) return inlineVal;
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("-")) {
        throw new Error(`missing value for ${key}`);
      }
      i++;
      return v;
    };
    if (key === "--help" || key === "-h") {
      throw new HelpRequested("uninstall");
    }
    switch (key) {
      case "--data-dir":
        out.dataDir = next();
        break;
      case "--purge":
        out.purge = true;
        break;
      case "--yes":
      case "-y":
        out.yes = true;
        break;
      default:
        throw new Error(`unknown flag: ${arg}`);
    }
  }
  return out;
}

function parseIntFlag(name: string, raw: string): number {
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) throw new Error(`${name} expects an integer (got "${raw}")`);
  return n;
}

function parseEnum<T extends string>(name: string, raw: string, allowed: readonly T[]): T {
  if ((allowed as readonly string[]).includes(raw)) return raw as T;
  throw new Error(`${name} must be one of ${allowed.join(", ")} (got "${raw}")`);
}
