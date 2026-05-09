import { z } from "zod";

const MAX_DOC_BYTES = 2_000_000;

// Mirror of `DocPageDTO` from `@/server/docs` — duplicated here so the
// shape can be referenced from client code without importing the
// server-only module.
export type DocPageDTO = {
  id: string;
  title: string;
  emoji: string;
  content: string;
  mdPath: string | null;
  children: DocPageDTO[];
};

// Restrict to markdown files inside the project's `docs/` directory and
// disallow any path traversal — the host write path also re-validates.
export const DocFileWriteSchema = z.object({
  mdPath: z
    .string()
    .trim()
    .min(1)
    .max(4096)
    .regex(/^docs\//, { message: "Path must start with docs/" })
    .refine((p) => !p.includes(".."), { message: "Path must not contain .." })
    .refine((p) => /\.md$/i.test(p), {
      message: "Path must end with .md",
    }),
  content: z.string().max(MAX_DOC_BYTES),
});
export type DocFileWriteInput = z.infer<typeof DocFileWriteSchema>;
