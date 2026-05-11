import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { hosts, type Host } from "@/lib/db/schema/hosts";

/**
 * Look up a host record by the SHA-256 hash of its API key. Returns
 * `undefined` if no row matches — callers should treat that as a 401.
 */
export async function findHostByTokenHash(
  tokenHash: string,
): Promise<Host | undefined> {
  return db.query.hosts.findFirst({ where: eq(hosts.tokenHash, tokenHash) });
}

export async function findHostById(id: string): Promise<Host | undefined> {
  return db.query.hosts.findFirst({ where: eq(hosts.id, id) });
}

/**
 * Persist that a host just (re)connected: status flips to `connected`,
 * protocol version and client metadata are refreshed from the hello
 * frame, and `last_seen_at` advances so the UI can show "online now".
 */
export async function markHostConnected(
  hostId: string,
  data: {
    protocolVersion: string;
    clientInfo: unknown;
  },
): Promise<void> {
  const now = new Date();
  await db
    .update(hosts)
    .set({
      status: "connected",
      protocolVersion: data.protocolVersion,
      clientInfo: data.clientInfo,
      lastSeenAt: now,
      updatedAt: now,
    })
    .where(eq(hosts.id, hostId));
}

/**
 * Persist that a host's open WS just closed. `last_seen_at` is left
 * pointing at the most recent contact — the UI uses the gap between
 * that and `now()` to render "disconnected 3m ago".
 */
export async function markHostDisconnected(hostId: string): Promise<void> {
  const now = new Date();
  await db
    .update(hosts)
    .set({ status: "disconnected", updatedAt: now })
    .where(eq(hosts.id, hostId));
}

/**
 * Bump `last_seen_at` without touching status. Called from the WS pong
 * handler (debounced) so a long-lived connection keeps its "last seen"
 * timestamp fresh — otherwise the UI would show whatever value was
 * stamped at connect time, even hours later.
 */
export async function markHostSeen(hostId: string): Promise<void> {
  await db
    .update(hosts)
    .set({ lastSeenAt: new Date() })
    .where(eq(hosts.id, hostId));
}
