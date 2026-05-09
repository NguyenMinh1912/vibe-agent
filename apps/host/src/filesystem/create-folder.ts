import { mkdir, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

import type {
  CreateFolderRequest,
  CreateFolderResponse,
} from "@vibe/host-protocol";

import { HostError } from "../lib/error";

export async function createFolder(
  input: CreateFolderRequest,
): Promise<CreateFolderResponse> {
  const parent = input.parent.trim();
  const name = input.name.trim();

  if (!isAbsolute(parent)) {
    throw HostError.badRequest("Parent path must be absolute");
  }
  if (name.includes("/") || name.includes("\\") || name === "." || name === "..") {
    throw HostError.badRequest("Folder name must be a single path segment");
  }

  const normalizedParent = resolve(parent);
  let parentStats;
  try {
    parentStats = await stat(normalizedParent);
  } catch {
    throw HostError.notFound(`Parent does not exist: ${normalizedParent}`);
  }
  if (!parentStats.isDirectory()) {
    throw HostError.badRequest(
      `Parent is not a directory: ${normalizedParent}`,
    );
  }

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
