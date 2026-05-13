import { LineCounter, parseDocument, type Node } from "yaml";

import { WorkflowSpecSchema, type WorkflowSpec } from "./spec-schema";

export type SpecError = {
  // Zero-based path of the failing field, e.g. `["steps", 2, "credential"]`.
  path: (string | number)[];
  message: string;
  // 1-based line/column. Falls back to (1,1) when the YAML AST can't
  // locate the node (e.g. a missing top-level field).
  line: number;
  col: number;
};

export type ParseResult =
  | { ok: true; spec: WorkflowSpec }
  | { ok: false; errors: SpecError[] };

const FALLBACK_POS = { line: 1, col: 1 };

/**
 * Parse + validate a YAML workflow spec. On failure returns each error with
 * a line/column so the YAML editor can show inline markers.
 *
 * The yaml library's CST tracks character offsets per node, which the
 * LineCounter converts to (line, col). We walk the path Zod gives us
 * through the parsed Document to find the offending node, then convert.
 */
export function parseWorkflowSpec(input: string): ParseResult {
  const lineCounter = new LineCounter();
  const doc = parseDocument(input, {
    lineCounter,
    // Keep things plain: anchors/aliases are too clever for our config and
    // tag-typed values would let users smuggle non-strings into env etc.
    prettyErrors: false,
    strict: true,
  });

  if (doc.errors.length > 0) {
    return {
      ok: false,
      errors: doc.errors.map((e) => {
        const pos = e.pos?.[0];
        const lc = pos != null ? lineCounter.linePos(pos) : FALLBACK_POS;
        return {
          path: [],
          message: e.message,
          line: lc.line,
          col: lc.col,
        };
      }),
    };
  }

  const raw = doc.toJS({ maxAliasCount: 0 });
  const parsed = WorkflowSpecSchema.safeParse(raw);
  if (parsed.success) return { ok: true, spec: parsed.data };

  return {
    ok: false,
    errors: parsed.error.issues.map((issue) => {
      const node = doc.getIn(issue.path, true) as Node | undefined;
      const range = node?.range?.[0];
      const lc = range != null ? lineCounter.linePos(range) : FALLBACK_POS;
      return {
        path: issue.path.filter(
          (segment): segment is string | number =>
            typeof segment === "string" || typeof segment === "number",
        ),
        message: issue.message,
        line: lc.line,
        col: lc.col,
      };
    }),
  };
}
