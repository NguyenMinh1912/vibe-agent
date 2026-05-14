import { isAbsolute, resolve } from "node:path";

/**
 * Single source of truth for host-process configuration. Built once at
 * boot from CLI flags / env vars and passed explicitly to the modules
 * that need it. Modules SHOULD NOT call `process.env.*` directly —
 * route the read through here so the resolution order stays in one place
 * and future config knobs are easy to discover.
 *
 * Today this struct is consumed by `cli.ts` and `index.ts`. Later phases
 * will thread it through `agent-client.ts`, `outbox/relay.ts`, and the
 * agent / ci-cd runtimes to retire the remaining direct env reads.
 */
export type HostConfig = {
  /** Per-host API key — required, secrets the WS link + outbox POSTs. */
  apiKey: string;
  /** Web app base URL used for both the relay and the agent-link dial. */
  webUrl: string | undefined;
  /** Absolute path to the host's SQLite store. */
  dbPath: string;
  /** Binary invoked by the agent launcher; default `"claude"`. */
  claudeBin: string;
  /** Enables debug-level logging across the host. */
  debug: boolean;
  /** True when `NODE_ENV !== "production"`. */
  isDev: boolean;
};

export type HostConfigOverrides = {
  apiKey?: string;
  webUrl?: string;
  dbPath?: string;
};

const TRUTHY = new Set(["1", "true", "yes", "on"]);

function envFlag(name: string): boolean {
  const raw = process.env[name];
  return typeof raw === "string" && TRUTHY.has(raw.toLowerCase());
}

function resolveDbPathFrom(raw: string | undefined): string {
  if (!raw) return resolve(process.cwd(), "data/host.db");
  return isAbsolute(raw) ? raw : resolve(process.cwd(), raw);
}

/**
 * Build the runtime config from `process.env` (after CLI flags have
 * patched it). Overrides win over env when both are present.
 */
export function loadHostConfig(overrides: HostConfigOverrides = {}): HostConfig {
  const apiKey = (overrides.apiKey ?? process.env.VIBE_HOST_KEY)?.trim();
  if (!apiKey) {
    throw new Error(
      "VIBE_HOST_KEY is required " +
        "(pair this host with a web app via the /hosts UI to mint one)",
    );
  }
  const webUrl =
    (overrides.webUrl ?? process.env.VIBE_WEB_URL)?.trim() || undefined;
  const dbPath = resolveDbPathFrom(
    overrides.dbPath ?? process.env.HOST_DB_PATH?.trim(),
  );
  const claudeBin = process.env.CLAUDE_BIN?.trim() || "claude";
  // VIBE_CICD_DEBUG is the legacy gate (kept for back-compat). VIBE_HOST_DEBUG
  // is the new general flag — either enables debug-level logging.
  const debug = envFlag("VIBE_HOST_DEBUG") || envFlag("VIBE_CICD_DEBUG");
  const isDev = process.env.NODE_ENV !== "production";

  return { apiKey, webUrl, dbPath, claudeBin, debug, isDev };
}
