import "server-only";

import { mkdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import { ApiError } from "@/lib/api";
import { env } from "@/config/env";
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

function providerConfigsBaseDir(): string {
  return env.PROVIDER_CONFIGS_DIR ?? join(homedir(), ".vibe-agent", "providers");
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "provider";
}

async function writeProviderSettings(
  configDir: string,
  baseUrl: string | null | undefined,
  apiKey: string | null | undefined,
): Promise<void> {
  await mkdir(configDir, { recursive: true });

  const envVars: Record<string, string> = {};
  if (baseUrl) envVars["ANTHROPIC_BASE_URL"] = baseUrl;
  if (apiKey) envVars["ANTHROPIC_API_KEY"] = apiKey;

  const settings = Object.keys(envVars).length > 0 ? { env: envVars } : {};
  await writeFile(
    join(configDir, "settings.json"),
    JSON.stringify(settings, null, 2),
    "utf8",
  );
}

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
    kind: row.kind,
    baseUrl: row.baseUrl ?? null,
    claudeConfigDir: row.claudeConfigDir ?? null,
    codexHome: row.codexHome ?? null,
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
  const { items, total } = await listProvidersPage({
    page: q.page,
    pageSize: q.pageSize,
    kind: q.kind,
  });
  return {
    items: items.map(toAiProviderDTO),
    total,
    page: q.page,
    pageSize: q.pageSize,
  };
}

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

  // Claude providers get an auto-created config directory named after the
  // provider (holds the ANTHROPIC_* settings). Codex providers authenticate
  // through codexHome instead, so they don't need one.
  let configDir: string | null = null;
  if (input.kind === "claude") {
    const slug = slugify(input.name);
    configDir = join(providerConfigsBaseDir(), slug);
    await writeProviderSettings(configDir, input.baseUrl, input.apiKey);
  }

  const row = await insertProvider(
    {
      name: input.name,
      kind: input.kind,
      baseUrl: input.baseUrl ?? null,
      claudeConfigDir: configDir,
      codexHome: input.codexHome ?? null,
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

  const fieldPatch: Partial<{
    name: string;
    kind: "claude" | "codex";
    baseUrl: string | null;
    claudeConfigDir: string | null;
    codexHome: string | null;
  }> = {};
  if (patch.name !== undefined) fieldPatch.name = patch.name;
  if (patch.kind !== undefined) fieldPatch.kind = patch.kind;
  if (patch.baseUrl !== undefined) fieldPatch.baseUrl = patch.baseUrl ?? null;
  if (patch.claudeConfigDir !== undefined)
    fieldPatch.claudeConfigDir = patch.claudeConfigDir ?? null;
  if (patch.codexHome !== undefined)
    fieldPatch.codexHome = patch.codexHome ?? null;

  // If baseUrl or apiKey changed, update the settings file in the config dir.
  if (patch.baseUrl !== undefined || patch.apiKey !== undefined) {
    const existing = await findProviderById(id);
    if (!existing) throw ApiError.notFound("Provider not found");
    const configDir = existing.claudeConfigDir;
    if (configDir) {
      await writeProviderSettings(
        configDir,
        patch.baseUrl !== undefined ? patch.baseUrl : existing.baseUrl,
        patch.apiKey,
      );
    }
  }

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
