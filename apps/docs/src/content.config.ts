import { defineCollection } from "astro:content";
import { docsLoader } from "@astrojs/starlight/loaders";
import { docsSchema } from "@astrojs/starlight/schema";

// Starlight reads every page from the `docs` collection under
// `src/content/docs/`. Extend the schema here only if you add custom
// frontmatter fields beyond Starlight's defaults.
export const collections = {
  docs: defineCollection({ loader: docsLoader(), schema: docsSchema() }),
};
