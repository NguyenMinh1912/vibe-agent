import "server-only";

import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { ProcessStartRequest } from "@vibe/host-protocol";

/**
 * Apply a process-start request's filesystem side-effects before the PTY
 * spawns: seed an isolated config home (copy auth/config out of a base dir)
 * and write any adapter-provided files. Best-effort copies; missing source
 * files are skipped.
 *
 * Web-side mirror of `apps/host/src/process/seed.ts` for the in-process
 * HostClient path. Keeping the seed in the process layer (rather than
 * web-side before dispatch) means codex's per-session `CODEX_HOME` is
 * always seeded on whichever host owns the PTY — including a paired host.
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
