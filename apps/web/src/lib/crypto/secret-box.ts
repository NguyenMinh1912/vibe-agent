import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const KEY_BYTES = 32;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

function loadKey(): Buffer {
  const raw = process.env.VIBE_CICD_SECRET_KEY;
  if (!raw) {
    throw new Error(
      "VIBE_CICD_SECRET_KEY is not set. Generate a base64-encoded 32-byte key with `openssl rand -base64 32`.",
    );
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(
      `VIBE_CICD_SECRET_KEY must decode to ${KEY_BYTES} bytes; got ${key.length}.`,
    );
  }
  return key;
}

export type EncryptedSecret = {
  cipher: string;
  nonce: string;
};

/**
 * Encrypt a plaintext secret (SSH private key contents, password, etc.)
 * with AES-256-GCM. Returns base64 ciphertext (with the auth tag
 * appended) and the random 12-byte nonce, both base64.
 */
export function encryptSecret(plaintext: string): EncryptedSecret {
  const key = loadKey();
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv(ALGO, key, nonce);
  const enc = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    cipher: Buffer.concat([enc, tag]).toString("base64"),
    nonce: nonce.toString("base64"),
  };
}

export function decryptSecret({ cipher, nonce }: EncryptedSecret): string {
  const key = loadKey();
  const nonceBuf = Buffer.from(nonce, "base64");
  const cipherBuf = Buffer.from(cipher, "base64");
  if (cipherBuf.length <= TAG_BYTES) {
    throw new Error("Ciphertext is too short to contain an auth tag.");
  }
  const tag = cipherBuf.subarray(cipherBuf.length - TAG_BYTES);
  const body = cipherBuf.subarray(0, cipherBuf.length - TAG_BYTES);
  const decipher = createDecipheriv(ALGO, key, nonceBuf);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(body), decipher.final()]).toString(
    "utf8",
  );
}
