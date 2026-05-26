import "server-only";

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type HostCliLocation =
  | {
      kind: "compiled";
      /** `node` interpreter to invoke. */
      interpreter: string;
      /** Absolute path to the compiled CLI entrypoint. */
      script: string;
    }
  | {
      kind: "source";
      /** `tsx` shim path. */
      interpreter: string;
      script: string;
    };

const SELF = fileURLToPath(import.meta.url);

/**
 * Walk up from `start` until we hit a directory containing
 * `pnpm-workspace.yaml`. Returns null if we walk past `/` without
 * finding one — caller is expected to bail with a clear error.
 */
function findWorkspaceRoot(start: string): string | null {
  let cur = start;
  for (;;) {
    if (existsSync(join(cur, "pnpm-workspace.yaml"))) return cur;
    const parent = dirname(cur);
    if (parent === cur) return null;
    cur = parent;
  }
}

/**
 * Resolve how to spawn the host CLI from the running web process.
 *
 * Production / packaged: prefers the compiled `apps/host/dist/cli.js`,
 * spawned via the current `node` interpreter.
 *
 * Dev: falls back to `apps/host/src/cli.ts` via `tsx` (resolved from
 * the workspace's `node_modules/.bin`), so `pnpm dev` works without
 * a prior `pnpm --filter vibe-agent build`.
 */
export function locateHostCli(): HostCliLocation {
  const root = findWorkspaceRoot(dirname(SELF));
  if (!root) {
    throw new Error(
      "Could not locate the workspace root from the running web process; " +
        "cannot determine where the vibe-agent host CLI lives.",
    );
  }

  const compiled = join(root, "apps", "host", "dist", "cli.js");
  if (existsSync(compiled)) {
    return {
      kind: "compiled",
      interpreter: process.execPath,
      script: compiled,
    };
  }

  const source = join(root, "apps", "host", "src", "cli.ts");
  const tsxBin = join(root, "node_modules", ".bin", "tsx");
  if (existsSync(source) && existsSync(tsxBin)) {
    return { kind: "source", interpreter: tsxBin, script: source };
  }

  throw new Error(
    `Host CLI not found. Expected either ${compiled} (run \`pnpm --filter vibe-agent build\`) ` +
      `or ${source} with tsx available at ${tsxBin}.`,
  );
}

/** Resolved workspace root, for callers that need it (e.g. logs paths). */
export function getWorkspaceRoot(): string {
  const root = findWorkspaceRoot(dirname(SELF));
  if (!root) {
    throw new Error(
      "Could not locate the workspace root from the running web process.",
    );
  }
  return resolve(root);
}
