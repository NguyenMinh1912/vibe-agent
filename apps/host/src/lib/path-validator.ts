import { stat } from "node:fs/promises";
import { isAbsolute, resolve } from "node:path";

import { HostError } from "./error";

/**
 * Small input-path helpers used by the filesystem RPC handlers. The
 * checks themselves are nothing fancy — `isAbsolute` + `resolve` for
 * normalisation, `stat` + `isDirectory` for type-checking — but having
 * them in one place keeps error wording uniform across endpoints and
 * gives Phase 4's "no `..` escape" / symlink-jail work an obvious home
 * to grow into if/when that's required.
 *
 * Today these helpers do NOT verify that the resolved path stays within
 * a configured project root; the host trusts whoever holds the API key.
 * Callers that need that guarantee should layer it on top.
 */

/**
 * Reject relative paths and normalize the input. Returns the normalized
 * absolute path. `label` is a human-readable field name used in the
 * error message (e.g. `"repoPath"`, `"Parent path"`).
 */
export function normalizeAbsolutePath(input: string, label: string): string {
  const trimmed = input.trim();
  if (!isAbsolute(trimmed)) {
    throw HostError.badRequest(`${label} must be absolute`);
  }
  return resolve(trimmed);
}

/**
 * Ensure the given path exists and points at a directory. Re-throws the
 * incoming `HostError` types so callers can chain this helper after
 * other validators without an extra try/catch layer.
 */
export async function assertDirectory(
  path: string,
  label: string,
): Promise<void> {
  let stats;
  try {
    stats = await stat(path);
  } catch {
    throw HostError.notFound(`${label} does not exist: ${path}`);
  }
  if (!stats.isDirectory()) {
    throw HostError.badRequest(`${label} is not a directory: ${path}`);
  }
}

/**
 * Reject anything that isn't a single filesystem segment. Used by
 * folder-create endpoints to make sure the user-supplied name can't
 * traverse the parent path.
 */
export function assertSingleSegmentName(name: string, label: string): void {
  if (
    name.length === 0 ||
    name.includes("/") ||
    name.includes("\\") ||
    name === "." ||
    name === ".."
  ) {
    throw HostError.badRequest(`${label} must be a single path segment`);
  }
}
