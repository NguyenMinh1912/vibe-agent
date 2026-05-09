import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";

import { env } from "@/config/env";

const VERSION = "v1";

function requireSecret(): string {
  if (!env.AUTH_SECRET) {
    throw new Error(
      "AUTH_SECRET must be set to encrypt/decrypt secrets at rest",
    );
  }
  return env.AUTH_SECRET;
}

function deriveKey(purpose: string, length: number): Buffer {
  return scryptSync(requireSecret(), `vibe-agent:${purpose}`, length);
}

export function encryptString(plain: string): string {
  const key = deriveKey("gh-token", 32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plain, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${iv.toString("base64url")}:${tag.toString("base64url")}:${ciphertext.toString("base64url")}`;
}

export function decryptString(blob: string): string {
  const [version, ivB64, tagB64, ctB64] = blob.split(":");
  if (version !== VERSION || !ivB64 || !tagB64 || !ctB64) {
    throw new Error("Invalid encrypted blob format");
  }
  const key = deriveKey("gh-token", 32);
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  const plain = Buffer.concat([
    decipher.update(Buffer.from(ctB64, "base64url")),
    decipher.final(),
  ]);
  return plain.toString("utf8");
}

export function signPayload(payload: string): string {
  const key = deriveKey("hmac", 32);
  return createHmac("sha256", key).update(payload).digest("base64url");
}

export function verifySignature(payload: string, signature: string): boolean {
  const expected = signPayload(payload);
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
