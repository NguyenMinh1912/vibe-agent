import "server-only";

import type { Readable } from "node:stream";

/**
 * Object storage boundary contract.
 *
 * Implementations target S3-compatible backends (real AWS S3 or MinIO).
 * The interface stays minimal until a concrete consumer (attachments,
 * issue uploads, log archives, …) lands — `listObjects` / `copyObject` /
 * multipart helpers will be added when something actually needs them.
 *
 * Reads return streams (not Buffers) so large objects don't have to be
 * fully materialised in memory; presign is the primary upload path so
 * the Next.js server can avoid proxying bytes for client-side uploads.
 */
export interface ObjectStorageClient {
  /** Upload an object. `body` may be a Buffer/Uint8Array or a readable stream. */
  putObject(
    key: string,
    body: Buffer | Uint8Array | Readable,
    opts?: PutObjectOptions,
  ): Promise<PutObjectResult>;

  /** Stream an object's bytes back. Throws if the object does not exist. */
  getObject(key: string): Promise<GetObjectResult>;

  /** Delete an object. No-op if the object does not exist. */
  deleteObject(key: string): Promise<void>;

  /**
   * Fetch object metadata without downloading the body.
   * Returns `null` when the object does not exist — callers want
   * existence checks, not try/catch.
   */
  headObject(key: string): Promise<ObjectMetadata | null>;

  /** Presign a PUT URL so the browser can upload bytes directly. */
  presignPutUrl(key: string, opts?: PresignOptions): Promise<PresignedUrl>;

  /** Presign a GET URL so the browser can download bytes directly. */
  presignGetUrl(key: string, opts?: PresignOptions): Promise<PresignedUrl>;
}

export interface PutObjectOptions {
  contentType?: string;
  contentLength?: number;
  metadata?: Record<string, string>;
}

export interface PutObjectResult {
  key: string;
  etag?: string;
}

export interface GetObjectResult {
  body: Readable;
  contentType?: string;
  contentLength?: number;
  etag?: string;
}

export interface ObjectMetadata {
  contentType?: string;
  contentLength: number;
  etag?: string;
  lastModified?: Date;
}

export interface PresignOptions {
  /** TTL in seconds. Falls back to env.S3_PRESIGN_TTL_SECONDS. */
  expiresInSeconds?: number;
  /** Restrict the upload to this content type (only for presignPutUrl). */
  contentType?: string;
}

export interface PresignedUrl {
  url: string;
  expiresAt: Date;
}
