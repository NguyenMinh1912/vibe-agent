import { MCP_SERVER_TEMPLATES } from "./templates";
import type {
  ApiKeyFieldSpec,
  McpServerTemplate,
  McpServerTemplateAuth,
} from "./types";

export type {
  ApiKeyFieldSpec,
  McpCatalogEntryDTO,
  McpServerCategory,
  McpServerTemplate,
  McpServerTemplateAuth,
} from "./types";
export { MCP_SERVER_TEMPLATES } from "./templates";

// Single accessor so a future swap to a remote/JSON registry only
// touches this function.
export function listMcpServerTemplates(): readonly McpServerTemplate[] {
  return MCP_SERVER_TEMPLATES;
}

export function findMcpServerTemplate(
  id: string,
): McpServerTemplate | null {
  return MCP_SERVER_TEMPLATES.find((t) => t.id === id) ?? null;
}

export function findTemplateAuthOption(
  template: McpServerTemplate,
  kind: McpServerTemplateAuth["kind"],
): McpServerTemplateAuth | null {
  return template.authOptions.find((o) => o.kind === kind) ?? null;
}

export type BuildHeadersError =
  | { code: "missing-field"; fieldId: string }
  | { code: "empty-value"; fieldId: string }
  | { code: "unknown-field"; fieldId: string };

export type BuildHeadersResult =
  | { ok: true; headers: Record<string, string> }
  | { ok: false; error: BuildHeadersError };

// Map the user-supplied `apiKey` field map to the outbound headers
// blob persisted on the server row. Validates that every field
// declared by the template is present and non-empty, and rejects any
// extra keys (the install endpoint relies on this for input
// validation).
export function buildHeadersFromTemplate(args: {
  fields: readonly ApiKeyFieldSpec[];
  values: Record<string, string>;
}): BuildHeadersResult {
  const { fields, values } = args;
  const declared = new Set(fields.map((f) => f.id));
  for (const key of Object.keys(values)) {
    if (!declared.has(key)) {
      return { ok: false, error: { code: "unknown-field", fieldId: key } };
    }
  }
  const headers: Record<string, string> = {};
  for (const field of fields) {
    const raw = values[field.id];
    if (raw === undefined || raw === null) {
      return {
        ok: false,
        error: { code: "missing-field", fieldId: field.id },
      };
    }
    const value = raw.trim();
    if (value.length === 0) {
      return {
        ok: false,
        error: { code: "empty-value", fieldId: field.id },
      };
    }
    const template = field.template ?? "{value}";
    headers[field.headerName] = template.split("{value}").join(value);
  }
  return { ok: true, headers };
}
