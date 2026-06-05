import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type {
  SaveUploadRequest,
  SaveUploadResponse,
} from "@vibe/host-protocol";

// Where forwarded comment uploads land on the host filesystem so the
// interactive `claude` CLI (which runs here) can read them by absolute
// path. Mirrors the web app's VIBE_UPLOADS_DIR default.
function uploadsRoot(): string {
  const fromEnv = process.env.VIBE_UPLOADS_DIR?.trim();
  if (fromEnv) return fromEnv;
  return path.join(os.homedir(), ".vibe-agent", "uploads");
}

export async function saveUpload(
  input: SaveUploadRequest,
): Promise<SaveUploadResponse> {
  if (input.storageKey.includes("/") || input.storageKey.includes("\\")) {
    throw new Error(`Invalid storage key: ${input.storageKey}`);
  }
  const dir = uploadsRoot();
  await mkdir(dir, { recursive: true });
  const absPath = path.join(dir, input.storageKey);
  await writeFile(absPath, Buffer.from(input.contentBase64, "base64"));
  return { absPath };
}
