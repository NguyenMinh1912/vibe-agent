/**
 * Structured logger shared across the host process.
 *
 * Lifted from the original `ci-cd/log.ts` so the same scope-prefixed
 * format (`[scope] msg key=value …`) covers the agent runtime, outbox
 * relay, agent-link client, and bootstrap — not just CI/CD. The CI/CD
 * helper is now a thin re-export so existing call sites keep working.
 *
 * Gating:
 *  - `warn` / `error` always log — they're failure paths.
 *  - `info` logs when `NODE_ENV !== "production"` OR a debug flag is set.
 *  - `debug` logs only when a debug flag is set.
 *
 * Debug flags (either turns it on): `VIBE_HOST_DEBUG`, `VIBE_CICD_DEBUG`.
 * The latter is the legacy gate kept for backward compatibility.
 */

const TRUTHY = new Set(["1", "true", "yes", "on"]);

function envFlag(name: string): boolean {
  const raw = process.env[name];
  return typeof raw === "string" && TRUTHY.has(raw.toLowerCase());
}

function infoEnabled(): boolean {
  if (debugEnabled()) return true;
  return process.env.NODE_ENV !== "production";
}

function debugEnabled(): boolean {
  return envFlag("VIBE_HOST_DEBUG") || envFlag("VIBE_CICD_DEBUG");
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

export type Logger = {
  info: (msg: string, ctx?: Context) => void;
  debug: (msg: string, ctx?: Context) => void;
  warn: (msg: string, ctx?: Context) => void;
  error: (msg: string, err: unknown, ctx?: Context) => void;
};

export function createLogger(scope: string): Logger {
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
      const merged: Record<string, unknown> = { ...(ctx ?? {}) };
      merged.err = err instanceof Error ? err.message : String(err);
      console.error(fmt(scope, msg, merged));
      if (err instanceof Error && err.stack && infoEnabled()) {
        console.error(err.stack);
      }
    },
  };
}
