import "server-only";

import { env } from "@/config/env";

import { S3ObjectStorageImpl } from "./s3";
import type { ObjectStorageClient } from "./protocol";

export type {
  GetObjectResult,
  ObjectMetadata,
  ObjectStorageClient,
  PresignOptions,
  PresignedUrl,
  PutObjectOptions,
  PutObjectResult,
} from "./protocol";
export { S3ObjectStorageImpl } from "./s3";
export type { S3ObjectStorageConfig } from "./s3";

let cached: ObjectStorageClient | null = null;

/**
 * Resolve the process-wide object storage client. Lazy + memoised so a
 * partially-configured environment doesn't trip the SDK at boot — first
 * call throws `OBJECT_STORAGE_NOT_CONFIGURED` if required env vars
 * weren't supplied. The env-schema superRefine already enforces
 * all-or-nothing, so this only fires when nothing was set.
 */
export function getObjectStorage(): ObjectStorageClient {
  if (cached) return cached;

  if (
    !env.S3_BUCKET ||
    !env.S3_REGION ||
    !env.S3_ACCESS_KEY_ID ||
    !env.S3_SECRET_ACCESS_KEY
  ) {
    throw new Error(
      "OBJECT_STORAGE_NOT_CONFIGURED: set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY (and S3_ENDPOINT for MinIO) before calling getObjectStorage().",
    );
  }

  cached = new S3ObjectStorageImpl({
    bucket: env.S3_BUCKET,
    region: env.S3_REGION,
    accessKeyId: env.S3_ACCESS_KEY_ID,
    secretAccessKey: env.S3_SECRET_ACCESS_KEY,
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    presignTtlSeconds: env.S3_PRESIGN_TTL_SECONDS,
  });
  return cached;
}

/** Test-only hook: reset the cached client so tests can swap configs. */
export function __resetObjectStorageForTests(): void {
  cached = null;
}
