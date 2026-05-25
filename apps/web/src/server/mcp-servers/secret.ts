import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { env } from "@/config/env";
import { ApiError } from "@/lib/api";

const ALGO = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

function loadKey(): Buffer {
  if (!env.MCP_SECRET_KEY) {
    throw ApiError.unprocessable(
      "MCP_SECRET_KEY is not configured. Generate a base64-encoded 32-byte key with `openssl rand -base64 32` and set it in the environment before saving server headers.",
    );
  }
  const key = Buffer.from(env.MCP_SECRET_KEY, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `MCP_SECRET_KEY must decode to ${KEY_BYTES} bytes; got ${key.length}.`,
    );
  }
  return key;
}

export type EncryptedBlob = {
  cipher: string;
  nonce: string;
};

// Back-compat alias — many call sites still use `EncryptedHeaders`.
export type EncryptedHeaders = EncryptedBlob;

// Generic AES-256-GCM JSON envelope used for both headers and OAuth
// client/token payloads. The shape of the encrypted value is the
// caller's responsibility — they pass through `decryptJson<T>` and
// validate (typically with a Zod schema) at the boundary.
export function encryptJson(value: unknown): EncryptedBlob {
  const key = loadKey();
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGO, key, nonce);
  const enc = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    cipher: Buffer.concat([enc, tag]).toString("base64"),
    nonce: nonce.toString("base64"),
  };
}

export function decryptJson<T = unknown>(payload: EncryptedBlob): T {
  const key = loadKey();
  const nonceBuf = Buffer.from(payload.nonce, "base64");
  const cipherBuf = Buffer.from(payload.cipher, "base64");
  if (cipherBuf.length <= TAG_BYTES) {
    throw new Error("MCP ciphertext is too short.");
  }
  const tag = cipherBuf.subarray(cipherBuf.length - TAG_BYTES);
  const body = cipherBuf.subarray(0, cipherBuf.length - TAG_BYTES);
  const decipher = createDecipheriv(ALGO, key, nonceBuf);
  decipher.setAuthTag(tag);
  const plaintext = Buffer.concat([
    decipher.update(body),
    decipher.final(),
  ]).toString("utf8");
  return JSON.parse(plaintext) as T;
}

export function encryptHeaders(
  headers: Record<string, string>,
): EncryptedHeaders {
  return encryptJson(headers);
}

export function decryptHeaders(
  payload: EncryptedHeaders,
): Record<string, string> {
  const parsed = decryptJson(payload);
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Decrypted MCP headers payload is not an object.");
  }
  return parsed as Record<string, string>;
}

export function isEncryptedBlob(value: unknown): value is EncryptedBlob {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { cipher?: unknown }).cipher === "string" &&
    typeof (value as { nonce?: unknown }).nonce === "string"
  );
}

// Back-compat alias.
export const isEncryptedHeaders = isEncryptedBlob;
