import "server-only";

import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { env } from "@/config/env";

// Canonical on-disk location for user uploads on the WEB app's filesystem.
// The browser fetches thumbnails from here; the bytes are separately pushed
// to the session's host (HostClient.saveUpload) when forwarded to the CLI.
function uploadsRoot(): string {
  return (
    env.VIBE_UPLOADS_DIR ?? path.join(os.homedir(), ".vibe-agent", "uploads")
  );
}

export function pathForKey(storageKey: string): string {
  // storageKey is a flat `<uuid>.<ext>` name; reject anything with a
  // separator so a crafted key can't escape the uploads root.
  if (storageKey.includes("/") || storageKey.includes("\\")) {
    throw new Error(`Invalid storage key: ${storageKey}`);
  }
  return path.join(uploadsRoot(), storageKey);
}

export async function writeUploadBytes(
  storageKey: string,
  bytes: Buffer,
): Promise<void> {
  const dir = uploadsRoot();
  await mkdir(dir, { recursive: true });
  await writeFile(pathForKey(storageKey), bytes);
}

export async function readUploadBytes(storageKey: string): Promise<Buffer> {
  return readFile(pathForKey(storageKey));
}
