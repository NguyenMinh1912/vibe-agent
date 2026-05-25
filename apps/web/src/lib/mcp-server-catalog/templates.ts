import type { McpServerTemplate } from "./types";

// Curated catalog. Edits go through code review on purpose: URLs and
// auth defaults are security-relevant. Logo assets live under
// apps/web/public/mcp-logos/.
//
// Seed list (phase 1) is intentionally tiny: one OAuth template and
// one headers template, exercising both install paths end-to-end.
// Phase 4 (plan §10) expands this.
export const MCP_SERVER_TEMPLATES: readonly McpServerTemplate[] = [
  {
    id: "linear",
    name: "Linear",
    slug: "linear",
    description:
      "Search, create and update Linear issues, projects and cycles.",
    category: "productivity",
    logoUrl: "/mcp-logos/linear.svg",
    homepageUrl: "https://linear.app",
    docsUrl: "https://linear.app/docs/mcp",
    transport: "streamable-http",
    url: "https://mcp.linear.app/sse",
    authOptions: [{ kind: "oauth" }],
    featured: true,
  },
  {
    id: "context7",
    name: "Context7",
    slug: "context7",
    description:
      "Pull up-to-date documentation for any library, framework or SDK.",
    category: "docs",
    logoUrl: "/mcp-logos/context7.svg",
    homepageUrl: "https://context7.com",
    docsUrl: "https://context7.com/docs",
    transport: "streamable-http",
    url: "https://mcp.context7.com/mcp",
    authOptions: [
      {
        kind: "headers",
        fields: [
          {
            id: "apiKey",
            label: "API Key",
            placeholder: "ctx7sk-...",
            helpText:
              "Create a key under Settings → API in your Context7 dashboard.",
            headerName: "Authorization",
            template: "Bearer {value}",
            secret: true,
          },
        ],
      },
    ],
    featured: true,
  },
] as const;
