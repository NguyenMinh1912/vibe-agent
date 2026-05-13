import "server-only";

/**
 * Dev-mode logging helper for the web app's CI/CD trigger / ingest /
 * reconciler paths. Mirrors the host's logger so messages on both sides
 * of the WS/HTTP boundary have a consistent shape and are easy to grep.
 *
 * Gating:
 *  - `warn` / `error` always log.
 *  - `info` logs when `NODE_ENV !== 'production'` OR `VIBE_CICD_DEBUG`
 *    is truthy.
 *  - `debug` only logs when `VIBE_CICD_DEBUG` is truthy.
 */

const TRUTHY = new Set(["1", "true", "yes", "on"]);

function envFlag(name: string): boolean {
  const raw = process.env[name];
  return typeof raw === "string" && TRUTHY.has(raw.toLowerCase());
}

function infoEnabled(): boolean {
  if (envFlag("VIBE_CICD_DEBUG")) return true;
  return process.env.NODE_ENV !== "production";
}

function debugEnabled(): boolean {
  return envFlag("VIBE_CICD_DEBUG");
}

type Context = Record<string, unknown> | undefined;

function fmt(scope: string, msg: string, ctx: Context): string {
  if (!ctx) return `[${scope}] ${msg}`;
  const parts = Object.entries(ctx)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${formatValue(v)}`)
    .join(" ");
  return parts.length > 0 ? `[${scope}] ${msg} ${parts}` : `[${scope}] ${msg}`;
}

function formatValue(v: unknown): string {
  if (v === null) return "null";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export type CicdLogger = {
  info: (msg: string, ctx?: Context) => void;
  debug: (msg: string, ctx?: Context) => void;
  warn: (msg: string, ctx?: Context) => void;
  error: (msg: string, err: unknown, ctx?: Context) => void;
};

export function createCicdLogger(scope: string): CicdLogger {
  return {
    info(msg, ctx) {
      if (!infoEnabled()) return;
      console.log(fmt(scope, msg, ctx));
    },
    debug(msg, ctx) {
      if (!debugEnabled()) return;
      console.log(fmt(scope, msg, ctx));
    },
    warn(msg, ctx) {
      console.warn(fmt(scope, msg, ctx));
    },
    error(msg, err, ctx) {
      const merged: Context = { ...(ctx ?? {}) };
      merged.err = err instanceof Error ? err.message : String(err);
      console.error(fmt(scope, msg, merged));
      if (err instanceof Error && err.stack && infoEnabled()) {
        console.error(err.stack);
      }
    },
  };
}
