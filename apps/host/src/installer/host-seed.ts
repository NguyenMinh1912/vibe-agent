import { createHash, randomBytes } from "node:crypto";

import postgres from "postgres";

/**
 * Mirrors `generateHostKey` in
 * apps/web/src/server/host-agent/token.ts. Kept inline because the
 * installer (apps/host) can't import the web app's server-only modules,
 * and the key format is tiny + stable: `vbh_` + 32 random bytes (hex),
 * persisted only as its SHA-256 hash + an 8-char display prefix.
 */
const KEY_PREFIX = "vbh_";
const KEY_RANDOM_BYTES = 32;
const DISPLAY_PREFIX_LENGTH = 8;

export type GeneratedHostKey = {
  plaintext: string;
  tokenHash: string;
  tokenPrefix: string;
};

export function generateHostKey(): GeneratedHostKey {
  const plaintext = `${KEY_PREFIX}${randomBytes(KEY_RANDOM_BYTES).toString("hex")}`;
  return {
    plaintext,
    tokenHash: createHash("sha256").update(plaintext).digest("hex"),
    tokenPrefix: plaintext.slice(0, DISPLAY_PREFIX_LENGTH),
  };
}

export type SeedLocalHostInput = {
  databaseUrl: string;
  /** Email of the admin who will own the local host. */
  ownerEmail: string;
  /** Display name for the host row. */
  name?: string;
  /** Pre-generated key whose hash is stored. Plaintext is written to secrets.env. */
  key: GeneratedHostKey;
};

export type SeedLocalHostResult = {
  /** hosts.id of the provisioned local host. */
  hostId: string;
};

/**
 * Provision the auto-paired "local" host for a fresh install (VIBE-362):
 * insert a `hosts` row owned by the admin and select it as their active
 * host, so the app routes to the paired host daemon out of the box
 * instead of falling back to in-process mode.
 *
 * Idempotent: if the admin already owns a host named `name`, its token
 * is rotated to the freshly-generated hash so the key we just wrote to
 * secrets.env keeps authenticating (covers re-provisioning against a
 * reused external database).
 */
export async function seedLocalHost(
  input: SeedLocalHostInput,
): Promise<SeedLocalHostResult> {
  const name = input.name ?? "local";
  const sql = postgres(input.databaseUrl, {
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
  });
  try {
    const [owner] = await sql<{ id: string }[]>`
      SELECT id FROM users WHERE email = ${input.ownerEmail}
    `;
    if (!owner) {
      throw new Error(
        `cannot provision local host: no user with email ${input.ownerEmail}`,
      );
    }

    const hostId = await sql.begin(async (tx) => {
      const [existing] = await tx<{ id: string }[]>`
        SELECT id FROM hosts
        WHERE owner_id = ${owner.id} AND name = ${name}
        LIMIT 1
      `;
      let id: string;
      if (existing) {
        await tx`
          UPDATE hosts
          SET token_hash = ${input.key.tokenHash},
              token_prefix = ${input.key.tokenPrefix},
              status = 'awaiting_connection',
              updated_at = NOW()
          WHERE id = ${existing.id}
        `;
        id = existing.id;
      } else {
        const [row] = await tx<{ id: string }[]>`
          INSERT INTO hosts (owner_id, name, token_hash, token_prefix)
          VALUES (${owner.id}, ${name}, ${input.key.tokenHash}, ${input.key.tokenPrefix})
          RETURNING id
        `;
        if (!row) throw new Error("failed to insert local host row");
        id = row.id;
      }
      await tx`
        UPDATE users SET active_host_id = ${id}, updated_at = NOW()
        WHERE id = ${owner.id}
      `;
      return id;
    });

    return { hostId };
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Poll the `hosts` row until its status flips to `connected` (the host
 * daemon's WS hello landed) or the timeout elapses. Best-effort: callers
 * warn rather than fail the whole install if the handshake is slow, since
 * the daemon will keep retrying on its own.
 */
export async function waitForHostConnected(input: {
  databaseUrl: string;
  hostId: string;
  timeoutMs?: number;
  pollMs?: number;
}): Promise<boolean> {
  const timeoutMs = input.timeoutMs ?? 30_000;
  const pollMs = input.pollMs ?? 750;
  const sql = postgres(input.databaseUrl, {
    max: 1,
    idle_timeout: 5,
    connect_timeout: 10,
  });
  try {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const [row] = await sql<{ status: string }[]>`
        SELECT status FROM hosts WHERE id = ${input.hostId} LIMIT 1
      `;
      if (row?.status === "connected") return true;
      await new Promise((r) => setTimeout(r, pollMs));
    }
    return false;
  } finally {
    await sql.end({ timeout: 5 });
  }
}
