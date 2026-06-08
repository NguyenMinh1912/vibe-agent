import "server-only";

import { asc, count, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/lib/db";
import {
  agents,
  aiProviders,
  providerModels,
  type AiProvider,
  type NewAiProvider,
  type NewProviderModel,
  type ProviderModel,
} from "@/lib/db/schema";

export type AiProviderWithModels = AiProvider & { models: ProviderModel[] };

async function attachModels(
  rows: AiProvider[],
): Promise<AiProviderWithModels[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const models = await db
    .select()
    .from(providerModels)
    .where(inArray(providerModels.providerId, ids))
    .orderBy(asc(providerModels.createdAt));
  const byProvider = new Map<string, ProviderModel[]>();
  for (const m of models) {
    const list = byProvider.get(m.providerId) ?? [];
    list.push(m);
    byProvider.set(m.providerId, list);
  }
  return rows.map((r) => ({ ...r, models: byProvider.get(r.id) ?? [] }));
}

export async function listProvidersPage({
  page,
  pageSize,
  kind,
}: {
  page: number;
  pageSize: number;
  kind?: "claude" | "codex";
}): Promise<{ items: AiProviderWithModels[]; total: number }> {
  const offset = (page - 1) * pageSize;
  const where = kind ? eq(aiProviders.kind, kind) : undefined;
  const [rows, totalRows] = await Promise.all([
    db
      .select()
      .from(aiProviders)
      .where(where)
      .orderBy(desc(aiProviders.createdAt))
      .limit(pageSize)
      .offset(offset),
    db.select({ value: count() }).from(aiProviders).where(where),
  ]);
  const items = await attachModels(rows);
  return { items, total: totalRows[0]?.value ?? 0 };
}

export async function listAllProviders(): Promise<AiProviderWithModels[]> {
  const rows = await db
    .select()
    .from(aiProviders)
    .orderBy(asc(aiProviders.name));
  return attachModels(rows);
}

export async function findProviderById(
  id: string,
): Promise<AiProviderWithModels | null> {
  const [row] = await db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.id, id))
    .limit(1);
  if (!row) return null;
  const [withModels] = await attachModels([row]);
  return withModels ?? null;
}

export async function insertProvider(
  data: NewAiProvider,
  models: Array<Omit<NewProviderModel, "providerId">>,
): Promise<AiProviderWithModels> {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(aiProviders).values(data).returning();
    if (!row) throw new Error("Failed to insert provider");
    const inserted: ProviderModel[] = models.length
      ? await tx
          .insert(providerModels)
          .values(models.map((m) => ({ ...m, providerId: row.id })))
          .returning()
      : [];
    return { ...row, models: inserted };
  });
}

export async function updateProvider(
  id: string,
  patch: Partial<NewAiProvider>,
  modelsPatch?: Array<Omit<NewProviderModel, "providerId">>,
): Promise<AiProviderWithModels | null> {
  return db.transaction(async (tx) => {
    let row: AiProvider | undefined;
    if (Object.keys(patch).length > 0) {
      const [updated] = await tx
        .update(aiProviders)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(aiProviders.id, id))
        .returning();
      row = updated;
    } else {
      const [existing] = await tx
        .select()
        .from(aiProviders)
        .where(eq(aiProviders.id, id))
        .limit(1);
      row = existing;
    }
    if (!row) return null;

    let models: ProviderModel[];
    if (modelsPatch !== undefined) {
      await tx
        .delete(providerModels)
        .where(eq(providerModels.providerId, id));
      models = modelsPatch.length
        ? await tx
            .insert(providerModels)
            .values(
              modelsPatch.map((m) => ({ ...m, providerId: id })),
            )
            .returning()
        : [];
    } else {
      models = await tx
        .select()
        .from(providerModels)
        .where(eq(providerModels.providerId, id))
        .orderBy(asc(providerModels.createdAt));
    }
    return { ...row, models };
  });
}

export async function deleteProvider(id: string): Promise<boolean> {
  const rows = await db
    .delete(aiProviders)
    .where(eq(aiProviders.id, id))
    .returning({ id: aiProviders.id });
  return rows.length > 0;
}

export async function countAgentsUsingProvider(
  providerId: string,
): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(agents)
    .where(eq(agents.aiProviderId, providerId));
  return row?.value ?? 0;
}
