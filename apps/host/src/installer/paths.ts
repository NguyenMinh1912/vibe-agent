import { homedir } from "node:os";
import { resolve, join } from "node:path";

/**
 * Resolves where the installer puts its state. Precedence:
 *   1. explicit override (CLI flag)
 *   2. $VIBE_AGENT_HOME
 *   3. $XDG_DATA_HOME/vibe-agent (Linux convention)
 *   4. ~/.vibe-agent
 */
export function resolveDataDir(override?: string): string {
  if (override && override.length > 0) return resolve(override);
  const explicit = process.env.VIBE_AGENT_HOME?.trim();
  if (explicit) return resolve(explicit);
  const xdg = process.env.XDG_DATA_HOME?.trim();
  if (xdg) return resolve(xdg, "vibe-agent");
  return resolve(homedir(), ".vibe-agent");
}

export type DataPaths = {
  root: string;
  configFile: string;
  secretsFile: string;
  logsDir: string;
  installerLog: string;
  pg: {
    root: string;
    bin: string;
    data: string;
    log: string;
    pidFile: string;
  };
  web: {
    root: string;
    current: string;
    releases: string;
    log: string;
    pidFile: string;
  };
  host: {
    root: string;
    dbFile: string;
  };
};

export function buildPaths(dataDir: string): DataPaths {
  return {
    root: dataDir,
    configFile: join(dataDir, "config.json"),
    secretsFile: join(dataDir, "secrets.env"),
    logsDir: join(dataDir, "logs"),
    installerLog: join(dataDir, "logs", "installer.log"),
    pg: {
      root: join(dataDir, "pg"),
      bin: join(dataDir, "pg", "bin"),
      data: join(dataDir, "pg", "data"),
      log: join(dataDir, "pg", "postgres.log"),
      pidFile: join(dataDir, "pg", "postgres.pid"),
    },
    web: {
      root: join(dataDir, "web"),
      current: join(dataDir, "web", "current"),
      releases: join(dataDir, "web", "releases"),
      log: join(dataDir, "web", "web.log"),
      pidFile: join(dataDir, "web", "web.pid"),
    },
    host: {
      root: join(dataDir, "host"),
      dbFile: join(dataDir, "host", "host.db"),
    },
  };
}
