import { mkdir, stat } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

import { ApiError } from "@/lib/api";
import type {
  CreateFolderDTO,
  CreateFolderInput,
} from "@/lib/validations/filesystem-schema";

export async function createFolder(
  input: CreateFolderInput,
): Promise<CreateFolderDTO> {
  const parent = input.parent.trim();
  const name = input.name.trim();

  if (!isAbsolute(parent)) {
    throw ApiError.badRequest("Parent path must be absolute");
  }
  if (
    name.includes("/") ||
    name.includes("\\") ||
    name === "." ||
    name === ".."
  ) {
    throw ApiError.badRequest("Folder name must be a single path segment");
  }

  const normalizedParent = resolve(parent);
  let parentStats;
  try {
    parentStats = await stat(normalizedParent);
  } catch {
    throw ApiError.notFound(`Parent does not exist: ${normalizedParent}`);
  }
  if (!parentStats.isDirectory()) {
    throw ApiError.badRequest(
      `Parent is not a directory: ${normalizedParent}`,
    );
  }

  const target = join(normalizedParent, name);

  try {
    await mkdir(target);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EEXIST") {
      throw ApiError.conflict(`Folder already exists: ${target}`);
    }
    if (code === "EACCES" || code === "EPERM") {
      throw ApiError.forbidden(`Permission denied: ${target}`);
    }
    throw ApiError.internal("Failed to create folder");
  }

  return { path: target };
}
