import "server-only";

import { eq } from "drizzle-orm";

import { db } from "@/lib/db";
import { projects } from "@/lib/db/schema/projects";

const FALLBACK = "PROJ";
const BASE_LEN = 4;
// Cap retries so a wildly contended namespace can't loop forever — at
// MAX_ATTEMPTS we give up and let the unique-constraint surface as a 409.
const MAX_ATTEMPTS = 50;

/**
 * Derive a base key candidate from a project name.
 * Uppercase, alphanumeric only, first 4 chars; falls back to "PROJ" when
 * the name has fewer than 2 alphanumeric characters.
 */
export function deriveBaseKey(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (cleaned.length < 2) return FALLBACK;
  return cleaned.slice(0, BASE_LEN);
}

async function isKeyTaken(key: string): Promise<boolean> {
  const [row] = await db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.key, key))
    .limit(1);
  return Boolean(row);
}

/**
 * Find a unique project key derived from the supplied name. Tries the
 * base candidate first, then `BASE1`, `BASE2`, …
 *
 * There's an inherent race between the existence check and the eventual
 * INSERT; the unique constraint on `projects.key` is the source of truth.
 * Callers should retry on conflict.
 */
export async function generateUniqueProjectKey(name: string): Promise<string> {
  const base = deriveBaseKey(name);
  if (!(await isKeyTaken(base))) return base;
  for (let n = 1; n <= MAX_ATTEMPTS; n++) {
    const candidate = `${base}${n}`;
    if (!(await isKeyTaken(candidate))) return candidate;
  }
  // Last-ditch: timestamp suffix. Still subject to the unique constraint.
  return `${base}${Date.now().toString(36).toUpperCase()}`;
}
