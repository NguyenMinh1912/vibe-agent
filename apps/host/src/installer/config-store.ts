import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile, chmod } from "node:fs/promises";
import { dirname } from "node:path";
import { z } from "zod";

/**
 * Persisted answers from `vibe-agent install`. Read on every subsequent
 * `start` / `status` / `upgrade` invocation. Schema is versioned so
 * future installer releases can migrate older files in-place.
 */
export const INSTALLER_CONFIG_VERSION = 1;

const DeploymentMode = z.enum(["standalone", "split-host", "custom"]);
const PostgresMode = z.enum(["embedded", "external"]);

export const InstallerConfigSchema = z.object({
  version: z.literal(INSTALLER_CONFIG_VERSION),
  installedAt: z.string(),
  dataDir: z.string(),
  deploymentMode: DeploymentMode,
  web: z.object({
    port: z.number().int().min(1).max(65535),
    releaseTag: z.string().nullable(),
  }),
  postgres: z.object({
    mode: PostgresMode,
    /** Only populated when mode === "embedded". */
    port: z.number().int().min(1).max(65535).nullable(),
    /** Only populated when mode === "embedded". */
    listen: z.string().nullable(),
    /** Set when mode === "external" — DB URL stored in secrets.env, not here. */
    externalConfigured: z.boolean(),
  }),
  admin: z.object({
    email: z.string().nullable(),
    /** True once the admin user was inserted into the DB. */
    seeded: z.boolean(),
  }),
  // VIBE-362: the paired "local" host this install auto-provisions so the
  // app is usable out of the box without manual pairing. Optional + defaulted
  // so configs written before this field still parse (older installs ran in
  // in-process mode and have no local host to manage).
  host: z
    .object({
      /** True when install minted a "local" host + key and runs a paired daemon. */
      local: z.boolean(),
      /** The hosts.id of the auto-provisioned local host (null when local=false). */
      id: z.string().nullable(),
    })
    .default({ local: false, id: null }),
  autostart: z.object({
    enabled: z.boolean(),
    /** "systemd" | "launchd" | null */
    kind: z.string().nullable(),
  }),
  telemetry: z.object({
    enabled: z.boolean(),
  }),
});

export type InstallerConfig = z.infer<typeof InstallerConfigSchema>;

export async function readConfig(
  configFile: string,
): Promise<InstallerConfig | null> {
  if (!existsSync(configFile)) return null;
  const raw = await readFile(configFile, "utf8");
  const parsed = InstallerConfigSchema.safeParse(JSON.parse(raw));
  if (!parsed.success) {
    throw new Error(
      `config.json at ${configFile} is malformed: ${parsed.error.message}`,
    );
  }
  return parsed.data;
}

export async function writeConfig(
  configFile: string,
  config: InstallerConfig,
): Promise<void> {
  await mkdir(dirname(configFile), { recursive: true });
  await writeFile(configFile, JSON.stringify(config, null, 2) + "\n", "utf8");
  await chmod(configFile, 0o644);
}

/**
 * Strict KEY=VALUE map written to `secrets.env` with 0600 perms. The
 * web app and host process load this file on startup.
 */
export async function writeSecretsEnv(
  secretsFile: string,
  entries: Record<string, string>,
): Promise<void> {
  await mkdir(dirname(secretsFile), { recursive: true });
  const lines = Object.entries(entries)
    .map(([k, v]) => `${k}=${escapeEnvValue(v)}`)
    .join("\n");
  await writeFile(secretsFile, lines + "\n", "utf8");
  await chmod(secretsFile, 0o600);
}

export async function readSecretsEnv(
  secretsFile: string,
): Promise<Record<string, string> | null> {
  if (!existsSync(secretsFile)) return null;
  const raw = await readFile(secretsFile, "utf8");
  const out: Record<string, string> = {};
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

function escapeEnvValue(value: string): string {
  // Quote when the value contains anything that a downstream shell-style
  // parser might interpret. Newlines aren't supported.
  if (value.includes("\n")) {
    throw new Error("secrets.env values must not contain newlines");
  }
  if (/^[A-Za-z0-9_./:@\-+=]*$/.test(value)) return value;
  return `"${value.replace(/(["\\$`])/g, "\\$1")}"`;
}
