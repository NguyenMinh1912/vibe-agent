import { LineCounter, parseDocument, type Node } from "yaml";

import { resolveWorkflowDag, type ResolvedWorkflow } from "./dag";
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
  | { ok: true; spec: WorkflowSpec; resolved: ResolvedWorkflow }
  | { ok: false; errors: SpecError[] };

const FALLBACK_POS = { line: 1, col: 1 };

/**
 * Parse + validate a YAML workflow spec. On failure returns each error with
 * a line/column so the YAML editor can show inline markers.
 *
 * Validation runs in three phases:
 *  1. YAML lexer (catches malformed indentation, illegal anchors).
 *  2. Zod schema (catches shape, type, length violations).
 *  3. DAG resolver (assigns step ids, fills implicit dependsOn, catches
 *     duplicate ids, unknown references, dependency cycles).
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
  if (!parsed.success) {
    return {
      ok: false,
      errors: parsed.error.issues.map((issue) =>
        toSpecError(issue.path, issue.message, doc, lineCounter),
      ),
    };
  }

  const dag = resolveWorkflowDag(parsed.data);
  if (!dag.ok) {
    return {
      ok: false,
      errors: dag.errors.map((e) =>
        toSpecError(e.path, e.message, doc, lineCounter),
      ),
    };
  }

  return { ok: true, spec: parsed.data, resolved: dag.workflow };
}

// ---- Internals ------------------------------------------------------

function toSpecError(
  path: readonly (string | number | symbol)[],
  message: string,
  doc: ReturnType<typeof parseDocument>,
  lineCounter: LineCounter,
): SpecError {
  const concrete = path.filter(
    (segment): segment is string | number =>
      typeof segment === "string" || typeof segment === "number",
  );
  const node = doc.getIn(concrete, true) as Node | undefined;
  const range = node?.range?.[0];
  const lc = range != null ? lineCounter.linePos(range) : FALLBACK_POS;
  return {
    path: concrete,
    message,
    line: lc.line,
    col: lc.col,
  };
}
