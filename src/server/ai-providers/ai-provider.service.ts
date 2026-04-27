import "server-only";

import { ApiError } from "@/lib/api";
import type {
  AiProviderDTO,
  CreateAiProviderInput,
  ListAiProvidersQuery,
  ProviderModelDTO,
  UpdateAiProviderInput,
} from "@/lib/validations/ai-provider-schema";

import {
  type AiProviderWithModels,
  countAgentsUsingProvider,
  deleteProvider as deleteProviderRow,
  findProviderById,
  insertProvider,
  listAllProviders,
  listProvidersPage,
  updateProvider as updateProviderRow,
} from "./ai-provider.repository";

function toModelDTO(row: AiProviderWithModels["models"][number]): ProviderModelDTO {
  return {
    id: row.id,
    name: row.name,
    displayName: row.displayName,
    contextWindow: row.contextWindow,
  };
}

export function toAiProviderDTO(row: AiProviderWithModels): AiProviderDTO {
  return {
    id: row.id,
    name: row.name,
    claudeConfigDir: row.claudeConfigDir ?? null,
    models: row.models.map(toModelDTO),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function assertModelsUnique(
  models: CreateAiProviderInput["models"],
): void {
  const seen = new Set<string>();
  for (const m of models) {
    if (seen.has(m.name)) {
      throw ApiError.unprocessable(`Duplicate model id: ${m.name}`);
    }
    seen.add(m.name);
  }
}

export async function listAiProviders(q: ListAiProvidersQuery): Promise<{
  items: AiProviderDTO[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const { items, total } = await listProvidersPage(q);
  return {
    items: items.map(toAiProviderDTO),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

// Convenience for callers that need the full unpaginated list, e.g. the
// agent form's provider dropdown.
export async function listAllAiProviders(): Promise<AiProviderDTO[]> {
  const items = await listAllProviders();
  return items.map(toAiProviderDTO);
}

export async function getAiProviderById(id: string): Promise<AiProviderDTO> {
  const row = await findProviderById(id);
  if (!row) throw ApiError.notFound("Provider not found");
  return toAiProviderDTO(row);
}

export async function createAiProvider(
  input: CreateAiProviderInput,
): Promise<AiProviderDTO> {
  assertModelsUnique(input.models);
  const row = await insertProvider(
    {
      name: input.name,
      claudeConfigDir: input.claudeConfigDir ?? null,
    },
    input.models.map((m) => ({
      name: m.name,
      displayName: m.displayName,
      contextWindow: m.contextWindow,
    })),
  );
  return toAiProviderDTO(row);
}

export async function updateAiProvider(
  id: string,
  patch: UpdateAiProviderInput,
): Promise<AiProviderDTO> {
  if (patch.models) assertModelsUnique(patch.models);

  const fieldPatch: Partial<{ name: string; claudeConfigDir: string | null }> =
    {};
  if (patch.name !== undefined) fieldPatch.name = patch.name;
  if (patch.claudeConfigDir !== undefined)
    fieldPatch.claudeConfigDir = patch.claudeConfigDir ?? null;

  const row = await updateProviderRow(
    id,
    fieldPatch,
    patch.models?.map((m) => ({
      name: m.name,
      displayName: m.displayName,
      contextWindow: m.contextWindow,
    })),
  );
  if (!row) throw ApiError.notFound("Provider not found");
  return toAiProviderDTO(row);
}

export async function deleteAiProvider(id: string): Promise<void> {
  const inUse = await countAgentsUsingProvider(id);
  if (inUse > 0) {
    throw ApiError.conflict(
      `Provider is in use by ${inUse} agent${inUse === 1 ? "" : "s"} — reassign them first.`,
    );
  }
  const ok = await deleteProviderRow(id);
  if (!ok) throw ApiError.notFound("Provider not found");
}
