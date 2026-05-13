import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import type {
  CreateFolderRequest,
  CreateFolderResponse,
} from "@vibe/host-protocol";

import { HostError } from "../lib/error";
import {
  assertDirectory,
  assertSingleSegmentName,
  normalizeAbsolutePath,
} from "../lib/path-validator";

export async function createFolder(
  input: CreateFolderRequest,
): Promise<CreateFolderResponse> {
  const normalizedParent = normalizeAbsolutePath(input.parent, "Parent path");
  const name = input.name.trim();
  assertSingleSegmentName(name, "Folder name");
  await assertDirectory(normalizedParent, "Parent");

  const target = join(normalizedParent, name);

  try {
    await mkdir(target);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      throw HostError.conflict(`Folder already exists: ${target}`);
    }
    if (code === "EACCES" || code === "EPERM") {
      throw HostError.forbidden(`Permission denied: ${target}`);
    }
    throw HostError.internal("Failed to create folder");
  }

  return { path: target };
}
