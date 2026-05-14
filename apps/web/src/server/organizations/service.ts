import "server-only";

import { and, eq } from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { db } from "@/lib/db";
import { organizationMembers } from "@/lib/db/schema/organization-members";
import { organizations } from "@/lib/db/schema/organizations";
import type {
  OrganizationDTO,
  UpdateOrganizationInput,
} from "@/lib/validations/organization-schema";

function toDto(row: typeof organizations.$inferSelect): OrganizationDTO {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getOrganizationById(
  orgId: string,
): Promise<OrganizationDTO | null> {
  const [row] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, orgId))
    .limit(1);
  return row ? toDto(row) : null;
}

async function assertOwner(orgId: string, userId: string): Promise<void> {
  const [row] = await db
    .select({ role: organizationMembers.role })
    .from(organizationMembers)
    .where(
      and(
        eq(organizationMembers.organizationId, orgId),
        eq(organizationMembers.userId, userId),
      ),
    )
    .limit(1);
  if (!row) throw ApiError.notFound("Organization not found");
  if (row.role !== "owner") throw ApiError.forbidden();
}

export async function updateOrganization(
  orgId: string,
  input: UpdateOrganizationInput,
  actor: { userId: string },
): Promise<OrganizationDTO> {
  await assertOwner(orgId, actor.userId);

  // Drizzle's postgres-js driver throws an error with `code: '23505'` on a
  // unique-constraint violation. Surface that as 409 so the form can show
  // a friendly "slug taken" message.
  try {
    const [row] = await db
      .update(organizations)
      .set({ ...input, updatedAt: new Date() })
      .where(eq(organizations.id, orgId))
      .returning();
    if (!row) throw ApiError.notFound("Organization not found");
    return toDto(row);
  } catch (err) {
    if (
      typeof err === "object" &&
      err !== null &&
      "code" in err &&
      (err as { code?: string }).code === "23505"
    ) {
      throw ApiError.conflict("That workspace URL is already taken");
    }
    throw err;
  }
}
