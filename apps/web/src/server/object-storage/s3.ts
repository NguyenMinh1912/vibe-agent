import "server-only";

import { Readable } from "node:stream";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import type {
  GetObjectResult,
  ObjectMetadata,
  ObjectStorageClient,
  PresignOptions,
  PresignedUrl,
  PutObjectOptions,
  PutObjectResult,
} from "./protocol";

export interface S3ObjectStorageConfig {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Set to point at MinIO or another S3-compatible service. */
  endpoint?: string;
  /** Required for MinIO; default false for real AWS S3. */
  forcePathStyle?: boolean;
  /** Default TTL for presigned URLs. */
  presignTtlSeconds: number;
}

export class S3ObjectStorageImpl implements ObjectStorageClient {
  private readonly client: S3Client;
  private readonly bucket: string;
  private readonly presignTtlSeconds: number;

  constructor(config: S3ObjectStorageConfig) {
    this.bucket = config.bucket;
    this.presignTtlSeconds = config.presignTtlSeconds;
    this.client = new S3Client({
      region: config.region,
      endpoint: config.endpoint,
      forcePathStyle: config.forcePathStyle ?? false,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    });
  }

  async putObject(
    key: string,
    body: Buffer | Uint8Array | Readable,
    opts?: PutObjectOptions,
  ): Promise<PutObjectResult> {
    const result = await this.client.send(
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: key,
        Body: body,
        ContentType: opts?.contentType,
        ContentLength: opts?.contentLength,
        Metadata: opts?.metadata,
      }),
    );
    return { key, etag: result.ETag ?? undefined };
  }

  async getObject(key: string): Promise<GetObjectResult> {
    const result = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!result.Body) {
      throw new Error(`S3 GetObject returned empty body for key: ${key}`);
    }
    return {
      body: result.Body as Readable,
      contentType: result.ContentType ?? undefined,
      contentLength: result.ContentLength ?? undefined,
      etag: result.ETag ?? undefined,
    };
  }

  async deleteObject(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }

  async headObject(key: string): Promise<ObjectMetadata | null> {
    try {
      const result = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return {
        contentType: result.ContentType ?? undefined,
        contentLength: result.ContentLength ?? 0,
        etag: result.ETag ?? undefined,
        lastModified: result.LastModified ?? undefined,
      };
    } catch (err) {
      if (isNotFoundError(err)) return null;
      throw err;
    }
  }

  async presignPutUrl(
    key: string,
    opts?: PresignOptions,
  ): Promise<PresignedUrl> {
    const expiresIn = opts?.expiresInSeconds ?? this.presignTtlSeconds;
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: opts?.contentType,
    });
    const url = await getSignedUrl(this.client, command, { expiresIn });
    return { url, expiresAt: new Date(Date.now() + expiresIn * 1000) };
  }

  async presignGetUrl(
    key: string,
    opts?: PresignOptions,
  ): Promise<PresignedUrl> {
    const expiresIn = opts?.expiresInSeconds ?? this.presignTtlSeconds;
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    const url = await getSignedUrl(this.client, command, { expiresIn });
    return { url, expiresAt: new Date(Date.now() + expiresIn * 1000) };
  }
}

function isNotFoundError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e.name === "NotFound" || e.$metadata?.httpStatusCode === 404;
}
