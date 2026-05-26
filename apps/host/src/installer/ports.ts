import { createServer } from "node:net";

/**
 * Returns true when a TCP server can bind to `host:port`. We don't probe
 * by *connecting* — that would only catch ports already accepting; ports
 * bound but not yet accepting (or bound by another user) would slip
 * through.
 */
export async function isPortFree(
  port: number,
  host = "127.0.0.1",
): Promise<boolean> {
  return new Promise<boolean>((resolveResult) => {
    const server = createServer();
    server.once("error", () => {
      resolveResult(false);
    });
    server.once("listening", () => {
      server.close(() => resolveResult(true));
    });
    server.listen(port, host);
  });
}

/**
 * Walks up from `start` looking for the first free port. Returns null
 * if none are free within `range`. Skips `excludes` (e.g. the web port
 * when picking a Postgres port).
 */
export async function findFreePort(
  start: number,
  options: { host?: string; range?: number; excludes?: readonly number[] } = {},
): Promise<number | null> {
  const host = options.host ?? "127.0.0.1";
  const range = options.range ?? 100;
  const excludes = new Set(options.excludes ?? []);
  for (let p = start; p < start + range && p <= 65535; p++) {
    if (excludes.has(p)) continue;
    if (await isPortFree(p, host)) return p;
  }
  return null;
}

export function isValidPort(value: unknown): value is number {
  if (typeof value !== "number") return false;
  if (!Number.isInteger(value)) return false;
  return value >= 1024 && value <= 65535;
}
