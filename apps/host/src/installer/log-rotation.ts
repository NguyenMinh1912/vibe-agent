import { existsSync } from "node:fs";
import { rename, rm, stat } from "node:fs/promises";

const DEFAULT_MAX_BYTES = 50 * 1024 * 1024; // 50 MB
const DEFAULT_KEEP = 5;

/**
 * Lightweight log-rotation helper. Called before a service is started.
 * When `<file>` exceeds `maxBytes`, rotate:
 *
 *   file.<keep> is dropped, file.<n> -> file.<n+1>, file -> file.1.
 *
 * This is not "live" rotation — once the service has the fd open we
 * can't truncate without telling it. Good enough for the install/start
 * boundary, which is the only place we rotate today.
 */
export async function rotateIfNeeded(opts: {
  file: string;
  maxBytes?: number;
  keep?: number;
}): Promise<{ rotated: boolean; sizeBytes: number }> {
  const maxBytes = opts.maxBytes ?? DEFAULT_MAX_BYTES;
  const keep = opts.keep ?? DEFAULT_KEEP;
  if (!existsSync(opts.file)) return { rotated: false, sizeBytes: 0 };
  const s = await stat(opts.file);
  if (s.size <= maxBytes) return { rotated: false, sizeBytes: s.size };

  // Walk from the oldest -> newest so renames don't clobber.
  for (let i = keep; i >= 1; i--) {
    const src = i === 1 ? opts.file : `${opts.file}.${i - 1}`;
    const dst = `${opts.file}.${i}`;
    if (!existsSync(src)) continue;
    if (i === keep && existsSync(dst)) {
      await rm(dst, { force: true });
    }
    await rename(src, dst);
  }
  return { rotated: true, sizeBytes: s.size };
}
