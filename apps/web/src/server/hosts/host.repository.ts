import "server-only";

import { and, desc, eq, or } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  hostMembers,
  hosts,
  type Host,
  type HostMember,
  type NewHost,
} from "@/lib/db/schema/hosts";

/**
 * A host row joined with the requesting user's role on that host.
 * `role` is `"owner"` when the user owns the host, or the host_members
 * role when the user is shared in.
 */
export type HostWithRole = Host & { role: HostMember["role"] };

/**
 * Hosts the user can use — anything they own, plus anything explicitly
 * shared with them via `host_members`. Ordered by recency so the most
 * recently-touched host floats to the top of the picker.
 */
export async function listAccessibleHosts(
  userId: string,
): Promise<HostWithRole[]> {
  const owned = await db
    .select()
    .from(hosts)
    .where(eq(hosts.ownerId, userId))
    .orderBy(desc(hosts.updatedAt));

  const shared = await db
    .select({ host: hosts, member: hostMembers })
    .from(hostMembers)
    .innerJoin(hosts, eq(hostMembers.hostId, hosts.id))
    .where(eq(hostMembers.userId, userId))
    .orderBy(desc(hosts.updatedAt));

  // De-dup: owner rows always win the role. An owner can also appear in
  // host_members (e.g. left over from a previous role change) but the
  // owner role is what we want to surface.
  const ownedIds = new Set(owned.map((h) => h.id));
  const ownedRows: HostWithRole[] = owned.map((h) => ({
    ...h,
    role: "owner",
  }));
  const sharedRows: HostWithRole[] = shared
    .filter(({ host }) => !ownedIds.has(host.id))
    .map(({ host, member }) => ({ ...host, role: member.role }));

  return [...ownedRows, ...sharedRows];
}

/**
 * Fetch one host and the requesting user's role on it. Returns `null`
 * when the user has no access — callers should map to 404 so the API
 * doesn't leak the existence of hosts the user can't see.
 */
export async function findAccessibleHost(
  userId: string,
  hostId: string,
): Promise<HostWithRole | null> {
  const [row] = await db
    .select({ host: hosts, member: hostMembers })
    .from(hosts)
    .leftJoin(
      hostMembers,
      and(eq(hostMembers.hostId, hosts.id), eq(hostMembers.userId, userId)),
    )
    .where(
      and(
        eq(hosts.id, hostId),
        or(eq(hosts.ownerId, userId), eq(hostMembers.userId, userId)),
      ),
    )
    .limit(1);

  if (!row) return null;
  const role: HostMember["role"] =
    row.host.ownerId === userId ? "owner" : row.member?.role ?? "member";
  return { ...row.host, role };
}

export async function insertHost(data: NewHost): Promise<Host> {
  const [row] = await db.insert(hosts).values(data).returning();
  if (!row) throw new Error("Failed to insert host");
  return row;
}

export async function updateHost(
  id: string,
  patch: Partial<NewHost>,
): Promise<Host | null> {
  const [row] = await db
    .update(hosts)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(hosts.id, id))
    .returning();
  return row ?? null;
}

export async function deleteHost(id: string): Promise<boolean> {
  const rows = await db
    .delete(hosts)
    .where(eq(hosts.id, id))
    .returning({ id: hosts.id });
  return rows.length > 0;
}
