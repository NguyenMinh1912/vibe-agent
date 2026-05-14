import "server-only";

import { randomBytes } from "node:crypto";

const MAX_LEN = 40;

function baseSlug(input: string): string {
  const stripped = input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return stripped.length > 0 ? stripped.slice(0, MAX_LEN) : "workspace";
}

/**
 * Produce a workspace slug for a brand-new organization. Always appends a
 * short random suffix so concurrent registrations cannot collide on the
 * unique constraint; the user can rename to a clean slug during onboarding.
 */
export function slugifyWorkspace(input: string): string {
  const base = baseSlug(input);
  const suffix = randomBytes(3).toString("hex");
  const room = Math.max(MAX_LEN - suffix.length - 1, 1);
  return `${base.slice(0, room)}-${suffix}`;
}
