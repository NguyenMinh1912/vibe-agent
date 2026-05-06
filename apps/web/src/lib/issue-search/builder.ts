// Visual query builder model: a flat list of filter rows implicitly
// AND-ed together. The shape intentionally mirrors what a human would
// click in a Linear-style filter UI rather than the full JQL grammar —
// rows that would require OR / NOT / nested groups round-trip via the
// raw JQL textarea instead, so the builder doesn't have to model them.
//
// Round-tripping rules:
//   rows  → JQL string  via `serializeRows` (always succeeds)
//   JQL   → rows | null via `deserializeJql` (null = the JQL uses
//           syntax the builder can't render, e.g. OR or unknown fields)

import { parseIssueQuery } from "./parse";
import { type Ast, JqlParseError, type PredicateNode } from "./types";

export type BuilderField =
  | "status"
  | "priority"
  | "type"
  | "title"
  | "description"
  | "text"
  | "key"
  | "hasPR"
  | "created"
  | "updated";

export type BuilderOperator =
  // enum / id fields
  | "is"
  | "is_not"
  | "is_one_of"
  | "is_not_one_of"
  // text fields
  | "contains"
  | "not_contains"
  | "equals"
  | "not_equals"
  // boolean
  | "is_true"
  | "is_false"
  // dates
  | "on"
  | "before"
  | "after"
  | "on_or_before"
  | "on_or_after"
  // null checks
  | "is_empty"
  | "is_not_empty";

export type BuilderRow = {
  // Local UI id; not persisted.
  id: string;
  field: BuilderField;
  operator: BuilderOperator;
  // Always an array for uniformity. Single-value operators look at index 0;
  // *_one_of look at the whole list; null-check operators ignore it.
  values: string[];
};

// Serialize a list of rows into a JQL string. Empty input → "" so callers
// can treat empty as "no filter". Rows are joined with AND.
export function serializeRows(rows: BuilderRow[]): string {
  const parts = rows
    .map(rowToJql)
    .filter((part): part is string => part !== null);
  return parts.join(" AND ");
}

function rowToJql(row: BuilderRow): string | null {
  const field = jqlFieldName(row.field);
  switch (row.operator) {
    case "is": {
      const v = row.values[0];
      if (v === undefined) return null;
      return `${field} = ${formatValue(v)}`;
    }
    case "is_not": {
      const v = row.values[0];
      if (v === undefined) return null;
      return `${field} != ${formatValue(v)}`;
    }
    case "is_one_of": {
      if (row.values.length === 0) return null;
      return `${field} IN (${row.values.map(formatValue).join(", ")})`;
    }
    case "is_not_one_of": {
      if (row.values.length === 0) return null;
      return `${field} NOT IN (${row.values.map(formatValue).join(", ")})`;
    }
    case "contains": {
      const v = row.values[0];
      if (v === undefined || v.trim() === "") return null;
      return `${field} ~ ${formatValue(v)}`;
    }
    case "not_contains": {
      const v = row.values[0];
      if (v === undefined || v.trim() === "") return null;
      return `${field} !~ ${formatValue(v)}`;
    }
    case "equals": {
      const v = row.values[0];
      if (v === undefined || v.trim() === "") return null;
      return `${field} = ${formatValue(v)}`;
    }
    case "not_equals": {
      const v = row.values[0];
      if (v === undefined || v.trim() === "") return null;
      return `${field} != ${formatValue(v)}`;
    }
    case "is_true":
      return `${field} = true`;
    case "is_false":
      return `${field} = false`;
    case "on":
    case "before":
    case "after":
    case "on_or_before":
    case "on_or_after": {
      const v = row.values[0];
      if (v === undefined || v.trim() === "") return null;
      const op = DATE_OP[row.operator];
      return `${field} ${op} ${formatValue(v)}`;
    }
    case "is_empty":
      return `${field} IS EMPTY`;
    case "is_not_empty":
      return `${field} IS NOT EMPTY`;
  }
}

const DATE_OP = {
  on: "=",
  before: "<",
  after: ">",
  on_or_before: "<=",
  on_or_after: ">=",
} as const;

function jqlFieldName(field: BuilderField): string {
  // The parser canonicalises field names case-insensitively, but we emit
  // the form most natural to read in the textarea fallback.
  if (field === "hasPR") return "hasPR";
  return field;
}

// Tokenizer-friendly bareword: letters, digits, _-.:/. Matches what
// `tokenize.ts#isIdentPart` accepts so we can omit quotes when safe.
const BAREWORD_RE = /^[A-Za-z_][A-Za-z0-9_\-.:/]*$|^[0-9][A-Za-z0-9_\-.:/]*$/;
const RESERVED = new Set([
  "AND",
  "OR",
  "NOT",
  "IN",
  "IS",
  "EMPTY",
  "NULL",
]);

function formatValue(value: string): string {
  if (BAREWORD_RE.test(value) && !RESERVED.has(value.toUpperCase())) {
    return value;
  }
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

// Try to interpret a JQL string as a flat list of builder rows. Returns
// null when the AST contains anything the builder can't represent (OR,
// NOT outside builder-owned negation, unknown fields, unsupported
// operators) — the dialog falls back to raw-JQL mode in that case.
export function deserializeJql(input: string): BuilderRow[] | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return [];
  let ast: Ast | null;
  try {
    ast = parseIssueQuery(trimmed);
  } catch (err) {
    if (err instanceof JqlParseError) return null;
    throw err;
  }
  if (!ast) return [];
  const predicates = flattenAnd(ast);
  if (predicates === null) return null;
  const rows: BuilderRow[] = [];
  for (const p of predicates) {
    const row = predicateToRow(p);
    if (!row) return null;
    rows.push(row);
  }
  return rows;
}

// Walk a tree of AND nodes collecting predicate leaves. Any other
// internal node (OR / NOT) bails out with null.
function flattenAnd(ast: Ast): PredicateNode[] | null {
  if (ast.type === "predicate") return [ast];
  if (ast.type === "and") {
    const left = flattenAnd(ast.left);
    if (!left) return null;
    const right = flattenAnd(ast.right);
    if (!right) return null;
    return [...left, ...right];
  }
  return null;
}

let rowIdCounter = 0;
export function newRowId(): string {
  rowIdCounter += 1;
  return `row-${rowIdCounter}`;
}

function predicateToRow(p: PredicateNode): BuilderRow | null {
  const field = canonicalField(p.field);
  if (!field) return null;
  switch (p.kind) {
    case "compare":
      return compareToRow(field, p);
    case "in":
      return inToRow(field, p);
    case "empty":
      return {
        id: newRowId(),
        field,
        operator: p.negated ? "is_not_empty" : "is_empty",
        values: [],
      };
  }
}

function canonicalField(raw: string): BuilderField | null {
  switch (raw.toLowerCase()) {
    case "status":
      return "status";
    case "priority":
      return "priority";
    case "type":
    case "typeid":
      return "type";
    case "title":
      return "title";
    case "description":
      return "description";
    case "text":
      return "text";
    case "key":
      return "key";
    case "haspr":
    case "pr":
      return "hasPR";
    case "created":
    case "createdat":
      return "created";
    case "updated":
    case "updatedat":
      return "updated";
    default:
      return null;
  }
}

function compareToRow(
  field: BuilderField,
  p: Extract<PredicateNode, { kind: "compare" }>,
): BuilderRow | null {
  if (field === "hasPR") {
    if (p.op !== "eq") return null;
    const v = p.value.toLowerCase();
    if (v === "true" || v === "yes" || v === "1") {
      return { id: newRowId(), field, operator: "is_true", values: [] };
    }
    if (v === "false" || v === "no" || v === "0") {
      return { id: newRowId(), field, operator: "is_false", values: [] };
    }
    return null;
  }

  if (field === "created" || field === "updated") {
    const op = COMPARE_TO_DATE_OP[p.op];
    if (!op) return null;
    return { id: newRowId(), field, operator: op, values: [p.value] };
  }

  if (field === "status" || field === "priority" || field === "type") {
    if (p.op === "eq") {
      return { id: newRowId(), field, operator: "is", values: [p.value] };
    }
    if (p.op === "neq") {
      return { id: newRowId(), field, operator: "is_not", values: [p.value] };
    }
    return null;
  }

  // Text-ish fields (title, description, text, key)
  switch (p.op) {
    case "eq":
      return { id: newRowId(), field, operator: "equals", values: [p.value] };
    case "neq":
      return {
        id: newRowId(),
        field,
        operator: "not_equals",
        values: [p.value],
      };
    case "contains":
      return {
        id: newRowId(),
        field,
        operator: "contains",
        values: [p.value],
      };
    case "notContains":
      return {
        id: newRowId(),
        field,
        operator: "not_contains",
        values: [p.value],
      };
    default:
      return null;
  }
}

const COMPARE_TO_DATE_OP: Partial<
  Record<
    Extract<PredicateNode, { kind: "compare" }>["op"],
    BuilderOperator
  >
> = {
  eq: "on",
  lt: "before",
  gt: "after",
  lte: "on_or_before",
  gte: "on_or_after",
};

function inToRow(
  field: BuilderField,
  p: Extract<PredicateNode, { kind: "in" }>,
): BuilderRow | null {
  // IN only makes sense on enum-ish fields in the builder.
  if (
    field !== "status" &&
    field !== "priority" &&
    field !== "type" &&
    field !== "title" &&
    field !== "key"
  ) {
    return null;
  }
  return {
    id: newRowId(),
    field,
    operator: p.negated ? "is_not_one_of" : "is_one_of",
    values: p.values,
  };
}
