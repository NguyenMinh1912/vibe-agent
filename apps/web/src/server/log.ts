import "server-only";

/**
 * Structured logger for server-side modules in apps/web.
 *
 * Mirrors apps/host/src/lib/log.ts so log lines look the same across
 * the web and host processes: `[scope] msg key=value …`. Kept separate
 * (not a shared package) to avoid pulling host runtime deps into the
 * Next.js bundle.
 *
 * Gating:
 *  - `warn` / `error` always log.
 *  - `info` logs unless `NODE_ENV === "production"` (or a debug flag is set).
 *  - `debug` logs only when a debug flag is set.
 *
 * Debug flags (either turns it on): `VIBE_WEB_DEBUG`, `VIBE_DEBUG`.
 */

const TRUTHY = new Set(["1", "true", "yes", "on"]);

function envFlag(name: string): boolean {
  const raw = process.env[name];
  return typeof raw === "string" && TRUTHY.has(raw.toLowerCase());
}

function debugEnabled(): boolean {
  return envFlag("VIBE_WEB_DEBUG") || envFlag("VIBE_DEBUG");
}

function infoEnabled(): boolean {
  if (debugEnabled()) return true;
  return process.env.NODE_ENV !== "production";
}

type Context = Record<string, unknown> | undefined;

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

function fmt(scope: string, msg: string, ctx: Context): string {
  if (!ctx) return `[${scope}] ${msg}`;
  const parts = Object.entries(ctx)
    .filter(([, v]) => v !== undefined)
    .map(([k, v]) => `${k}=${formatValue(v)}`)
    .join(" ");
  return parts.length > 0 ? `[${scope}] ${msg} ${parts}` : `[${scope}] ${msg}`;
}

function causeChain(err: unknown): string[] {
  const out: string[] = [];
  let current: unknown = err;
  const seen = new Set<unknown>();
  while (current && !seen.has(current)) {
    seen.add(current);
    if (current instanceof Error) {
      out.push(`${current.name}: ${current.message}`);
      current = (current as { cause?: unknown }).cause;
    } else {
      out.push(String(current));
      break;
    }
  }
  return out;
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
      const chain = causeChain(err);
      const merged: Record<string, unknown> = { ...(ctx ?? {}) };
      merged.err = chain.length > 0 ? chain.join(" <- ") : String(err);
      console.error(fmt(scope, msg, merged));
      if (err instanceof Error && err.stack && infoEnabled()) {
        console.error(err.stack);
      }
    },
  };
}
