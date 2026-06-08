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
    // Streamable HTTP endpoint. The legacy `/sse` path serves the SSE
    // transport only and 404s on the POST `initialize` our client sends.
    url: "https://mcp.linear.app/mcp",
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
  {
    id: "gem-atlassian",
    name: "GEM Jira & Confluence",
    slug: "gem",
    description:
      "Search and update GEM's self-hosted Jira issues and Confluence pages.",
    category: "productivity",
    logoUrl: "/mcp-logos/gem.svg",
    homepageUrl: "http://172.16.10.95:8000",
    docsUrl: "http://172.16.10.95:8000/login",
    transport: "streamable-http",
    url: "http://172.16.10.95:8000/mcp",
    authOptions: [
      {
        kind: "headers",
        fields: [
          {
            id: "apiKey",
            label: "API Key",
            helpText:
              "Sign in at 172.16.10.95:8000/login to mint an API key.",
            headerName: "Authorization",
            template: "Bearer {value}",
            secret: true,
          },
        ],
      },
    ],
    featured: true,
  },
  {
    id: "notion",
    name: "Notion",
    slug: "notion",
    description:
      "Search Notion workspaces, read pages and databases, and append content.",
    category: "productivity",
    logoUrl: "/mcp-logos/notion.svg",
    homepageUrl: "https://notion.com",
    docsUrl: "https://developers.notion.com/guides/mcp/get-started-with-mcp",
    transport: "streamable-http",
    url: "https://mcp.notion.com/mcp",
    authOptions: [{ kind: "oauth" }],
  },
  {
    id: "atlassian",
    name: "Atlassian",
    slug: "atlassian",
    description:
      "Read and update Jira issues, Confluence pages, and Compass components.",
    category: "productivity",
    logoUrl: "/mcp-logos/atlassian.svg",
    homepageUrl: "https://atlassian.com",
    docsUrl:
      "https://support.atlassian.com/atlassian-rovo-mcp-server/docs/getting-started-with-the-atlassian-remote-mcp-server/",
    transport: "streamable-http",
    url: "https://mcp.atlassian.com/v1/mcp/authv2",
    authOptions: [{ kind: "oauth" }],
  },
  {
    id: "asana",
    name: "Asana",
    slug: "asana",
    description:
      "Manage Asana tasks, projects and portfolios. Tokens are scoped to MCP only.",
    category: "productivity",
    logoUrl: "/mcp-logos/asana.svg",
    homepageUrl: "https://asana.com",
    docsUrl: "https://developers.asana.com/docs/mcp-server",
    transport: "streamable-http",
    url: "https://mcp.asana.com/v2/mcp",
    authOptions: [{ kind: "oauth" }],
  },
  {
    id: "figma",
    name: "Figma",
    slug: "figma",
    description:
      "Read Figma files and design tokens. Requires a client allow-listed by Figma.",
    category: "design",
    logoUrl: "/mcp-logos/figma.svg",
    homepageUrl: "https://figma.com",
    docsUrl: "https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/",
    transport: "streamable-http",
    url: "https://mcp.figma.com/mcp",
    authOptions: [{ kind: "oauth" }],
  },
  {
    id: "canva",
    name: "Canva",
    slug: "canva",
    description:
      "Create, edit and search Canva designs from within your agent.",
    category: "design",
    logoUrl: "/mcp-logos/canva.svg",
    homepageUrl: "https://canva.com",
    docsUrl: "https://www.canva.dev/docs/mcp/",
    transport: "streamable-http",
    url: "https://mcp.canva.com/mcp",
    authOptions: [{ kind: "oauth" }],
  },
  {
    id: "webflow",
    name: "Webflow",
    slug: "webflow",
    description:
      "Read and update Webflow sites, collections and CMS items via the Data API.",
    category: "design",
    logoUrl: "/mcp-logos/webflow.svg",
    homepageUrl: "https://webflow.com",
    docsUrl: "https://developers.webflow.com/mcp/reference/how-it-works",
    transport: "streamable-http",
    url: "https://mcp.webflow.com/mcp",
    authOptions: [{ kind: "oauth" }],
  },
] as const;
