// Static descriptors for the curated MCP server catalog. Ships in
// code (no DB row); the actual list lives in `./templates.ts`.

export type McpServerCategory =
  | "productivity"
  | "design"
  | "dev-tools"
  | "docs"
  | "data"
  | "other";

export type ApiKeyFieldSpec = {
  // Form field id, e.g. "apiKey". Used as the key in the install
  // endpoint's `apiKey` map.
  id: string;
  label: string;
  placeholder?: string;
  // 1-line description / format hint shown under the input.
  helpText?: string;
  // Outbound header name (e.g. "Authorization", "X-Api-Key"). The
  // user's value is substituted into `template` to form the header
  // value.
  headerName: string;
  // The header value template. `{value}` is the only placeholder and
  // is replaced literally. Defaults to "{value}" in `templates.ts`
  // when the header is just the raw key.
  template: string;
  // Mask the input field in the UI. Defaults to true.
  secret?: boolean;
};

export type McpServerTemplateAuth =
  | {
      kind: "oauth";
      // Optional hint shown in the install dialog before the popup
      // opens. Scopes themselves are discovered from the protected-
      // resource metadata; this is purely UX.
      scopeHint?: string;
    }
  | {
      kind: "headers";
      fields: ApiKeyFieldSpec[];
    };

export type McpServerTemplate = {
  // Stable, URL-safe id (e.g. "linear"). Persisted on the
  // mcp_servers row so the catalog UI knows what template the row
  // came from.
  id: string;
  // Display name.
  name: string;
  // Default slug suggestion when installing. Subject to the same
  // ^[a-z][a-z0-9-]{1,32}$ rule as user slugs.
  slug: string;
  // Short blurb shown on the catalog card.
  description: string;
  category: McpServerCategory;
  // Path to a logo asset under `apps/web/public/`. Null falls back
  // to a generic placeholder.
  logoUrl: string | null;
  // Vendor homepage (rendered as an outbound link beside the name).
  homepageUrl: string;
  // Setup/auth docs link (rendered next to the API-key field).
  docsUrl: string | null;
  // Future-proofing: only "streamable-http" supported today.
  transport: "streamable-http";
  // Pre-filled MCP server endpoint URL.
  url: string;
  // Which auth paths the template supports. UI offers a toggle when
  // both are present; the first entry is the default.
  authOptions: McpServerTemplateAuth[];
  // When true, surface this template in the agent dialog's
  // "Install from catalog" quick-pick row.
  featured?: boolean;
};

// Wire shape returned by GET /api/v1/mcp-servers/catalog. Extends
// the static template with the per-user `installed` field.
export type McpCatalogEntryDTO = McpServerTemplate & {
  installed: {
    serverId: string;
    enabled: boolean;
    authKind: "headers" | "oauth";
    // Whether the install is usable: header rows present, or — for
    // OAuth — a token bundle was actually exchanged. False marks an
    // abandoned OAuth install (popup closed before authorizing).
    connected: boolean;
  } | null;
};
