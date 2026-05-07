import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { ApiError } from "@/lib/api";
import type { ApiKey } from "@/lib/db/schema/api-keys";

import {
  findActiveApiKeyByHash,
  findAgentByMcpApiKeyId,
  findApiKeyByIdForUser,
  insertApiKey,
  listApiKeysByUser,
  revokeApiKey,
  touchApiKey,
} from "./api-key.repository";
import { findUserById } from "./user.repository";
import type { Session, UserRole } from "./session";

const TOKEN_PREFIX = "vibe_";
// Length of the secret part after the prefix. 32 random bytes → 43 base64url
// chars, giving 256 bits of entropy.
const SECRET_BYTES = 32;
// Visible fragment kept on the row for UI display ("vibe_AbCdEfGh…").
const PREFIX_PREVIEW_CHARS = TOKEN_PREFIX.length + 8;

export type ApiKeyDTO = {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
};

export type CreatedApiKey = ApiKeyDTO & {
  // Plaintext token. Returned ONLY by createApiKey — never stored, never
  // re-derivable from the row. The caller must surface this to the user
  // immediately and store nothing on the server side.
  token: string;
};

function toApiKeyDTO(row: ApiKey): ApiKeyDTO {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function generateToken(): { token: string; prefix: string } {
  const secret = randomBytes(SECRET_BYTES).toString("base64url");
  const token = `${TOKEN_PREFIX}${secret}`;
  return { token, prefix: token.slice(0, PREFIX_PREVIEW_CHARS) };
}

export async function createApiKey(
  userId: string,
  name: string,
): Promise<CreatedApiKey> {
  const { token, prefix } = generateToken();
  const keyHash = hashToken(token);
  const row = await insertApiKey({
    userId,
    name,
    keyHash,
    prefix,
  });
  return { ...toApiKeyDTO(row), token };
}

export async function listApiKeys(userId: string): Promise<ApiKeyDTO[]> {
  const rows = await listApiKeysByUser(userId);
  return rows.map(toApiKeyDTO);
}

export async function revokeApiKeyForUser(
  id: string,
  userId: string,
): Promise<void> {
  const existing = await findApiKeyByIdForUser(id, userId);
  if (!existing) throw ApiError.notFound("API key not found");
  if (existing.revokedAt) return; // already revoked — idempotent
  const ok = await revokeApiKey(id, userId);
  if (!ok) throw ApiError.notFound("API key not found");
}

// Constant-time string compare to avoid leaking the prefix character-by-
// character when an attacker times the response. Both inputs are SHA-256
// hex digests, so they are always the same length.
function safeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
}

export async function resolveApiKeySession(
  token: string,
): Promise<Session | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const keyHash = hashToken(token);
  const row = await findActiveApiKeyByHash(keyHash);
  if (!row) return null;
  // Defense-in-depth: confirm the row we got back actually matches the
  // hash we computed. A unique index on key_hash makes a collision
  // impossible in practice, but the constant-time compare is cheap.
  if (!safeEqualHex(row.keyHash, keyHash)) return null;

  const user = await findUserById(row.userId);
  if (!user) return null;

  // Fire-and-forget: bumping last_used_at must not slow down the request.
  void touchApiKey(row.id).catch(() => undefined);

  // Agent-bound key? Attach the allowlist so the MCP server can scope
  // tools/list and tools/call. User-bound keys leave `agent` undefined,
  // preserving the unrestricted MCP behavior.
  const agent = await findAgentByMcpApiKeyId(row.id);

  return {
    user: {
      id: user.id,
      email: user.email,
      role: user.role as UserRole,
    },
    // API key sessions don't expire on their own — revocation is the only
    // way to terminate them. Surface a far-future expiry so callers that
    // check `expiresAt` don't trip.
    expiresAt: new Date("9999-12-31T00:00:00Z"),
    ...(agent ? { agent } : {}),
  };
}
