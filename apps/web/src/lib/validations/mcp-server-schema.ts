import { z } from "zod";

import { PaginationSchema } from "./common";

// URL-safe identifier used to prefix tool names in the merged
// listTools output (`<slug>__<tool>`). Lowercase letters/digits/hyphen,
// must start with a letter, length 2-33. Globally unique.
export const McpServerSlugSchema = z
  .string()
  .trim()
  .min(2, { message: "Slug must be at least 2 characters" })
  .max(33, { message: "Slug must be at most 33 characters" })
  .regex(/^[a-z][a-z0-9-]{1,32}$/, {
    message:
      "Slug must start with a letter and contain only lowercase letters, digits, or hyphens",
  });

// Headers map for outbound MCP requests. Values are arbitrary strings
// (typically `Authorization: Bearer …`). Keep small.
export const McpHeadersSchema = z.record(
  z.string().min(1).max(64),
  z.string().min(1).max(2000),
);

// Drives both the form UI and the server's outbound-header builder. New
// rows default to 'headers' so legacy callers keep working without
// passing the field.
export const McpAuthKindSchema = z.enum(["headers", "oauth"]);
export type McpAuthKind = z.infer<typeof McpAuthKindSchema>;

export const CreateMcpServerSchema = z.object({
  name: z.string().trim().min(1, { message: "Name is required" }).max(100),
  slug: McpServerSlugSchema,
  description: z.string().trim().max(500).nullable().optional(),
  url: z
    .string()
    .trim()
    .url({ message: "URL must be a valid http(s) URL" })
    .max(500),
  authKind: McpAuthKindSchema.optional(),
  headers: McpHeadersSchema.optional(),
  enabled: z.boolean().optional(),
});
export type CreateMcpServerInput = z.infer<typeof CreateMcpServerSchema>;

export const UpdateMcpServerSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).nullable().optional(),
    url: z.string().trim().url().max(500).optional(),
    authKind: McpAuthKindSchema.optional(),
    // `null` clears the stored headers; omitting the field leaves them
    // intact. Sending an empty object stores `{}`.
    headers: McpHeadersSchema.nullable().optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field is required",
  });
export type UpdateMcpServerInput = z.infer<typeof UpdateMcpServerSchema>;

export const ListMcpServersQuerySchema = PaginationSchema;
export type ListMcpServersQuery = z.infer<typeof ListMcpServersQuerySchema>;

// Body for POST /api/v1/mcp-servers/test-connection. `id` is optional;
// when present the server falls back to stored (decrypted) headers if
// the client omits them — lets users re-test a saved server without
// re-revealing secrets in the form.
export const TestMcpServerConnectionSchema = z.object({
  id: z.string().uuid().optional(),
  url: z
    .string()
    .trim()
    .url({ message: "URL must be a valid http(s) URL" })
    .max(500),
  headers: McpHeadersSchema.optional(),
});
export type TestMcpServerConnectionInput = z.infer<
  typeof TestMcpServerConnectionSchema
>;

export type TestMcpServerConnectionResult =
  | { ok: true; toolCount: number; latencyMs: number }
  | { ok: false; error: string };

// Public DTO — never includes plaintext headers. The UI fetches headers
// via the dedicated reveal endpoint when the user opens an edit dialog.
export type McpServerDTO = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  url: string;
  enabled: boolean;
  hasHeaders: boolean;
  authKind: McpAuthKind;
  // OAuth status — null when authKind === 'headers' or the row has
  // never been connected. `connectedAt` is the ISO timestamp of the
  // most recent successful token exchange.
  oauth: {
    connectedAt: string | null;
    subject: string | null;
    hasTokens: boolean;
  } | null;
  // Stable id of the catalog template this row was installed from,
  // or null for fully-custom servers. Drives logo + "From catalog"
  // badge in the UI.
  templateId: string | null;
  createdAt: string;
  updatedAt: string;
};

export type McpServerWithHeadersDTO = McpServerDTO & {
  headers: Record<string, string>;
};

export type McpServerToolInfo = {
  name: string;
  description: string;
};

// Per-agent allowlist for a given server. `allowedTools` lists upstream
// tool names without the `<slug>__` prefix.
export const SetAgentMcpServerToolsSchema = z.object({
  allowedTools: z.array(z.string().trim().min(1).max(200)).max(256),
});
export type SetAgentMcpServerToolsInput = z.infer<
  typeof SetAgentMcpServerToolsSchema
>;

export type AgentMcpServerDTO = {
  serverId: string;
  slug: string;
  name: string;
  enabled: boolean;
  allowedTools: string[];
};

// Body for POST /api/v1/mcp-servers/install. Creates a row from a
// curated catalog template + the user's chosen auth path. For OAuth
// the response includes the authorization URL so the UI can open
// the popup in the same click.
export const InstallMcpServerSchema = z.object({
  templateId: z.string().trim().min(1).max(64),
  // Optional overrides; default to the template's own slug/name and
  // are auto-suffixed for slug collisions.
  slug: McpServerSlugSchema.optional(),
  name: z.string().trim().min(1).max(100).optional(),
  authKind: McpAuthKindSchema,
  // Required when authKind === "headers". Field ids must match the
  // template's `fields[].id` list — extra keys are rejected.
  apiKey: z.record(z.string().min(1).max(64), z.string().min(1).max(2000)).optional(),
  // Optional same-origin redirect target used by the OAuth callback.
  // Ignored for headers auth.
  returnTo: z.string().min(1).max(500).optional(),
});
export type InstallMcpServerInput = z.infer<typeof InstallMcpServerSchema>;

export type InstallMcpServerResult = {
  server: McpServerDTO;
  // Set when authKind is "oauth" — the client opens this URL in a
  // popup. Headers installs don't include this field.
  oauthStart?: { authorizationUrl: string };
};
