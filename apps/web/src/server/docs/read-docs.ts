import "server-only";

import { readdir, readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import type { DocPageDTO } from "@/lib/validations/docs-schema";

export type { DocPageDTO } from "@/lib/validations/docs-schema";

const DOCS_FOLDER = "docs";
const INDEX_NAMES = ["index.md", "README.md", "readme.md"];

/**
 * Read the docs tree from `<repoPath>/docs/`.
 *
 * - `.md` files become leaf pages.
 * - Subdirectories become parent pages; their content comes from
 *   `index.md` / `README.md` if present.
 * - Title is the first `# heading` of the markdown, falling back to a
 *   humanized filename.
 *
 * Returns `[]` if the folder doesn't exist.
 */
export async function readProjectDocs(repoPath: string): Promise<DocPageDTO[]> {
  const docsRoot = join(repoPath, DOCS_FOLDER);
  try {
    const s = await stat(docsRoot);
    if (!s.isDirectory()) return [];
  } catch {
    return [];
  }
  return readDir(docsRoot, "");
}

async function readDir(
  absDir: string,
  relPrefix: string,
): Promise<DocPageDTO[]> {
  const dirents = await readdir(absDir, { withFileTypes: true });
  const indexEntry = dirents.find(
    (d) => d.isFile() && INDEX_NAMES.includes(d.name),
  );

  const pages: DocPageDTO[] = [];

  for (const d of dirents) {
    if (d.name.startsWith(".")) continue;
    if (indexEntry && d.name === indexEntry.name) continue;

    const abs = join(absDir, d.name);
    if (d.isDirectory()) {
      const rel = relPrefix ? `${relPrefix}/${d.name}` : d.name;
      pages.push(await readDirAsPage(abs, rel, d.name));
    } else if (d.isFile() && d.name.toLowerCase().endsWith(".md")) {
      const baseName = d.name.replace(/\.md$/i, "");
      const rel = relPrefix ? `${relPrefix}/${baseName}` : baseName;
      pages.push(await readFileAsPage(abs, rel, baseName));
    }
  }

  pages.sort((a, b) => a.title.localeCompare(b.title));
  return pages;
}

async function readFileAsPage(
  absPath: string,
  id: string,
  baseName: string,
): Promise<DocPageDTO> {
  const content = await readFile(absPath, "utf8");
  return {
    id,
    title: extractTitle(content) ?? humanize(baseName),
    emoji: "",
    content,
    mdPath: `${DOCS_FOLDER}/${id}.md`,
    children: [],
  };
}

async function readDirAsPage(
  absDir: string,
  id: string,
  dirName: string,
): Promise<DocPageDTO> {
  const dirents = await readdir(absDir, { withFileTypes: true });
  const indexEntry = dirents.find(
    (d) => d.isFile() && INDEX_NAMES.includes(d.name),
  );

  let title = humanize(dirName);
  let content = "";
  let mdPath: string | null = null;
  if (indexEntry) {
    content = await readFile(join(absDir, indexEntry.name), "utf8");
    title = extractTitle(content) ?? title;
    mdPath = `${DOCS_FOLDER}/${id}/${indexEntry.name}`;
  }

  const children = await readDir(absDir, id);

  return {
    id,
    title,
    emoji: "",
    content,
    mdPath,
    children,
  };
}

function extractTitle(markdown: string): string | null {
  const match = markdown.match(/^\s*#\s+(.+?)\s*$/m);
  return match ? match[1].trim() : null;
}

function humanize(name: string): string {
  const cleaned = name.replace(/[-_]+/g, " ").trim();
  if (!cleaned) return name;
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}
