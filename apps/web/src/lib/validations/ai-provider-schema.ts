import { z } from "zod";

import { PaginationSchema } from "./common";

const ConfigDirField = z
  .string()
  .trim()
  .max(1024)
  .nullable()
  .transform((v) => (v && v.length > 0 ? v : null));

// Base transforms — call .optional() at usage site so the update schema
// gets truly optional output types (string | null | undefined).
const BaseUrlTransform = z
  .string()
  .trim()
  .url({ message: "Base URL must be a valid URL" })
  .max(2048)
  .nullable()
  .transform((v: string | null) => (v && v.length > 0 ? v : null));

const ApiKeyTransform = z
  .string()
  .trim()
  .max(512)
  .nullable()
  .transform((v: string | null) => (v && v.length > 0 ? v : null));

export const ProviderKindSchema = z.enum(["claude", "codex"]);
export type ProviderKind = z.infer<typeof ProviderKindSchema>;

export const ProviderModelInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: "Model id is required" })
    .max(100),
  displayName: z
    .string()
    .trim()
    .min(1, { message: "Display name is required" })
    .max(100),
  contextWindow: z.coerce
    .number()
    .int({ message: "Context window must be a whole number" })
    .positive({ message: "Context window must be greater than 0" })
    .max(10_000_000),
});
export type ProviderModelInput = z.infer<typeof ProviderModelInputSchema>;

export const CreateAiProviderSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  kind: ProviderKindSchema.default("claude"),
  baseUrl: BaseUrlTransform.optional(),
  apiKey: ApiKeyTransform.optional(),
  claudeConfigDir: ConfigDirField.optional(),
  codexHome: ConfigDirField.optional(),
  models: z
    .array(ProviderModelInputSchema)
    .min(1, { message: "At least one model is required" })
    .max(50),
});
export type CreateAiProviderInput = z.infer<typeof CreateAiProviderSchema>;

export const UpdateAiProviderSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    kind: ProviderKindSchema.optional(),
    baseUrl: BaseUrlTransform.optional(),
    apiKey: ApiKeyTransform.optional(),
    claudeConfigDir: ConfigDirField.optional(),
    codexHome: ConfigDirField.optional(),
    models: z.array(ProviderModelInputSchema).min(1).max(50).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateAiProviderInput = z.infer<typeof UpdateAiProviderSchema>;

export const ListAiProvidersQuerySchema = PaginationSchema.extend({
  kind: ProviderKindSchema.optional(),
});
export type ListAiProvidersQuery = z.infer<typeof ListAiProvidersQuerySchema>;

export type ProviderModelDTO = {
  id: string;
  name: string;
  displayName: string;
  contextWindow: number;
};

export type AiProviderDTO = {
  id: string;
  name: string;
  kind: ProviderKind;
  baseUrl: string | null;
  claudeConfigDir: string | null;
  codexHome: string | null;
  models: ProviderModelDTO[];
  createdAt: string;
  updatedAt: string;
};
