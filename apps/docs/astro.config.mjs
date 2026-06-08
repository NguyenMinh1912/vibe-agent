// @ts-check
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";

// End-user documentation site for vibe-agent.
//
// This is a standalone static site: `astro build` emits plain HTML/CSS/JS to
// `dist/`, which is served by any static host (Cloudflare Pages, Netlify, S3,
// GitHub Pages, …). It shares the monorepo for one PR flow, but is deployed on
// its OWN pipeline and domain — it never rides along with the agents app.
//
// Set `site` to the production docs URL before the first deploy so canonical
// URLs, sitemap, and OpenGraph tags are correct.
export default defineConfig({
  // site: "https://docs.example.com",
  integrations: [
    starlight({
      title: "vibe-agent Docs",
      description:
        "Guides and reference for using vibe-agent — Linear-style task management with Claude Code sessions.",
      // Point this at the product repo / support channel.
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/",
        },
      ],
      // Sidebar nav. `autogenerate` builds the section from the folder's files,
      // ordered by each page's `sidebar.order` frontmatter (falling back to
      // title). Add a section here when you add a top-level content folder.
      sidebar: [
        {
          label: "Getting Started",
          items: [{ autogenerate: { directory: "getting-started" } }],
        },
        {
          label: "Guides",
          items: [{ autogenerate: { directory: "guides" } }],
        },
        {
          label: "Reference",
          items: [{ autogenerate: { directory: "reference" } }],
        },
      ],
      customCss: ["./src/styles/custom.css"],
    }),
  ],
});
