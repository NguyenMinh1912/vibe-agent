import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { ProcessStartRequest } from "@vibe/host-protocol";

/**
 * Apply a process-start request's filesystem side-effects on THIS host
 * before the PTY spawns: seed an isolated config home (copy auth/config out
 * of a base dir) and write any adapter-provided files. Best-effort copies;
 * missing source files are skipped.
 *
 * This runs wherever the PTY lives — which is the point: codex's per-session
 * `CODEX_HOME` must be seeded on the host that owns the process, not on the
 * web app's filesystem. Mirrors the web-side in-process applier so codex
 * behaves identically whether the host is in-process or paired.
 */
export async function applyProcessSeed(
  input: Pick<ProcessStartRequest, "seed" | "files">,
): Promise<void> {
  if (input.seed) {
    await mkdir(input.seed.homeDir, { recursive: true });
    await Promise.all(
      input.seed.copy.map((name) =>
        copyFile(
          join(input.seed!.baseDir, name),
          join(input.seed!.homeDir, name),
        ).catch(() => undefined),
      ),
    );
  }
  for (const file of input.files ?? []) {
    await mkdir(dirname(file.path), { recursive: true });
    await writeFile(file.path, file.content, "utf8");
  }
}
