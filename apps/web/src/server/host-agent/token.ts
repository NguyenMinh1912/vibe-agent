import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Public prefix on every generated host API key. Lets users (and our
 * logs) recognise these at a glance and gives us room to introduce a
 * second key type later without ambiguity.
 */
const KEY_PREFIX = "vbh_";

/** Length of the random portion, hex-encoded. 32 bytes ⇒ 256 bits. */
const KEY_RANDOM_BYTES = 32;

/** Characters of the plaintext we show after creation so users can tell keys apart. */
const DISPLAY_PREFIX_LENGTH = 8;

export type GeneratedHostKey = {
  /** The plaintext key. Shown to the user ONCE and never persisted. */
  plaintext: string;
  /** SHA-256(plaintext) in hex. Persisted; used to verify inbound connections. */
  tokenHash: string;
  /** First N chars of the plaintext (e.g. "vbh_a1b2"). Persisted for UI display. */
  tokenPrefix: string;
};

/**
 * Mint a fresh host API key. The plaintext is shown to the user exactly
 * once at creation time; only its SHA-256 hash and a short display
 * prefix are persisted.
 *
 * SHA-256 (no salt) is fine here because the key has 256 bits of entropy
 * already — there's nothing for a salt to defend against. The hash also
 * doubles as a unique lookup column so verifying an inbound connection
 * stays O(1) instead of scanning every row.
 */
export function generateHostKey(): GeneratedHostKey {
  const plaintext = `${KEY_PREFIX}${randomBytes(KEY_RANDOM_BYTES).toString("hex")}`;
  return {
    plaintext,
    tokenHash: hashHostKey(plaintext),
    tokenPrefix: plaintext.slice(0, DISPLAY_PREFIX_LENGTH),
  };
}

export function hashHostKey(plaintext: string): string {
  return createHash("sha256").update(plaintext).digest("hex");
}

/**
 * Constant-time compare two hex hashes. Both sides come from our own
 * code path, but using `timingSafeEqual` avoids any future regression
 * where a caller compares with `===`.
 */
export function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}
