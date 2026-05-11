import "server-only";

import { eq } from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { hosts, type Host } from "@/lib/db/schema/hosts";
import { users } from "@/lib/db/schema/users";
import type {
  CreatedHostKeyDTO,
  HostClientInfo,
  HostDTO,
  HostRole,
} from "@/lib/validations/host-schema";
import {
  generateHostKey,
} from "@/server/host-agent/token";
import { getHostConnectionRegistry } from "@/server/host-agent/registry";

import {
  type HostWithRole,
  deleteHost as deleteHostRow,
  findAccessibleHost,
  insertHost,
  listAccessibleHosts,
  updateHost as updateHostRow,
} from "./host.repository";

function toHostDTO(row: HostWithRole): HostDTO {
  return {
    id: row.id,
    name: row.name,
    status: row.status,
    role: row.role,
    tokenPrefix: row.tokenPrefix,
    protocolVersion: row.protocolVersion ?? null,
    clientInfo: (row.clientInfo as HostClientInfo | null) ?? null,
    lastSeenAt: row.lastSeenAt ? row.lastSeenAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listHostsForUser(userId: string): Promise<HostDTO[]> {
  const rows = await listAccessibleHosts(userId);
  return rows.map(toHostDTO);
}

export async function getHostForUser(
  userId: string,
  hostId: string,
): Promise<HostDTO> {
  const row = await findAccessibleHost(userId, hostId);
  if (!row) throw ApiError.notFound("Host not found");
  return toHostDTO(row);
}

const ROLE_RANK: Record<HostRole, number> = {
  member: 0,
  admin: 1,
  owner: 2,
};

/**
 * Load a host with the user's role and assert they meet `minRole`.
 * Throws `notFound` when the user can't see the host at all (so we
 * don't disclose existence) and `forbidden` when they can see it but
 * lack the required role.
 */
async function requireRole(
  userId: string,
  hostId: string,
  minRole: HostRole,
): Promise<HostWithRole> {
  const row = await findAccessibleHost(userId, hostId);
  if (!row) throw ApiError.notFound("Host not found");
  if (ROLE_RANK[row.role] < ROLE_RANK[minRole]) {
    throw ApiError.forbidden(
      `Requires ${minRole} role on this host (you are ${row.role})`,
    );
  }
  return row;
}

export async function createHostForUser(
  userId: string,
  input: { name: string },
): Promise<CreatedHostKeyDTO> {
  const key = generateHostKey();
  const row = await insertHost({
    ownerId: userId,
    name: input.name,
    tokenHash: key.tokenHash,
    tokenPrefix: key.tokenPrefix,
  });
  return {
    host: toHostDTO({ ...row, role: "owner" }),
    token: key.plaintext,
  };
}

export async function renameHost(
  userId: string,
  hostId: string,
  patch: { name?: string },
): Promise<HostDTO> {
  // Rename is treated as an admin-level operation. Owners qualify by
  // virtue of the role ranking.
  const existing = await requireRole(userId, hostId, "admin");
  const dbPatch: Partial<Host> = {};
  if (patch.name !== undefined) dbPatch.name = patch.name;
  const updated = await updateHostRow(hostId, dbPatch);
  if (!updated) throw ApiError.notFound("Host not found");
  return toHostDTO({ ...updated, role: existing.role });
}

export async function deleteHostForUser(
  userId: string,
  hostId: string,
): Promise<void> {
  await requireRole(userId, hostId, "owner");
  // Kick any live WS first so an in-flight RPC fails fast with a typed
  // disconnect error instead of waiting for the row delete to cascade.
  getHostConnectionRegistry().revoke(hostId);
  const ok = await deleteHostRow(hostId);
  if (!ok) throw ApiError.notFound("Host not found");
}

/**
 * Mint a new API key for an existing host. The previous key stops
 * authenticating immediately — both because the hash column is
 * overwritten and because any open WS gets closed with the
 * `token_revoked` close code so the host stops reconnecting until the
 * operator pastes the new key.
 */
export async function rotateHostToken(
  userId: string,
  hostId: string,
): Promise<CreatedHostKeyDTO> {
  const existing = await requireRole(userId, hostId, "admin");
  const key = generateHostKey();
  const updated = await updateHostRow(hostId, {
    tokenHash: key.tokenHash,
    tokenPrefix: key.tokenPrefix,
    // Park the host back in "awaiting_connection" until the new key
    // produces a successful hello frame; the UI can show this as
    // "waiting for reconnect after key rotation".
    status: "awaiting_connection",
  });
  if (!updated) throw ApiError.notFound("Host not found");
  getHostConnectionRegistry().revoke(hostId);
  return {
    host: toHostDTO({ ...updated, role: existing.role }),
    token: key.plaintext,
  };
}

export async function setActiveHostForUser(
  userId: string,
  hostId: string | null,
): Promise<void> {
  if (hostId !== null) {
    // Confirm the user can actually use this host before persisting,
    // otherwise we'd silently set a selection that breaks every
    // host-touching call until the user fixes it.
    await requireRole(userId, hostId, "member");
  }
  await db
    .update(users)
    .set({ activeHostId: hostId, updatedAt: new Date() })
    .where(eq(users.id, userId));
}
