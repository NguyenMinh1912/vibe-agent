import "server-only";

import {
  and,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  not,
  notInArray,
  or,
  type SQL,
} from "drizzle-orm";

import { ApiError } from "@/lib/api";
import { issues } from "@/lib/db/schema/issues";
import {
  type Ast,
  JqlParseError,
  parseIssueQuery,
  type PredicateNode,
} from "@/lib/issue-search";
import {
  IssuePrioritySchema,
  IssueStatusSchema,
} from "@/lib/validations/issue-schema";

// Compile a free-form JQL-style query string to a Drizzle SQL where
// fragment that can be AND-ed onto an existing query. Returns undefined
// when the input is empty so callers can skip adding a clause.
export function compileIssueQuery(input: string | undefined): SQL | undefined {
  if (input === undefined) return undefined;
  let ast: Ast | null;
  try {
    ast = parseIssueQuery(input);
  } catch (err) {
    if (err instanceof JqlParseError) {
      throw ApiError.badRequest(
        `Invalid search query: ${err.message}`,
        { position: err.position },
      );
    }
    throw err;
  }
  if (!ast) return undefined;
  return buildSql(ast);
}

function buildSql(ast: Ast): SQL {
  switch (ast.type) {
    case "and": {
      const result = and(buildSql(ast.left), buildSql(ast.right));
      // `and` returns SQL | undefined only when every child is undefined,
      // which can't happen here since both children come from buildSql.
      return result!;
    }
    case "or": {
      const result = or(buildSql(ast.left), buildSql(ast.right));
      return result!;
    }
    case "not":
      return not(buildSql(ast.expr));
    case "predicate":
      return buildPredicate(ast);
  }
}

function buildPredicate(node: PredicateNode): SQL {
  const field = node.field.toLowerCase();
  switch (field) {
    case "status":
      return statusPredicate(node);
    case "priority":
      return priorityPredicate(node);
    case "key":
      return textColumnPredicate(node, issues.key, { caseSensitive: false });
    case "title":
      return textColumnPredicate(node, issues.title, { caseSensitive: false });
    case "description":
      return textColumnPredicate(node, issues.description, {
        caseSensitive: false,
        nullable: true,
      });
    case "text":
      return freeTextPredicate(node);
    case "type":
    case "typeid":
      return typeIdPredicate(node);
    case "haspr":
    case "pr":
      return hasPrPredicate(node);
    case "created":
    case "createdat":
      return datePredicate(node, issues.createdAt);
    case "updated":
    case "updatedat":
      return datePredicate(node, issues.updatedAt);
    default:
      throw fieldError(node.field, `Unknown field '${node.field}'`);
  }
}

function statusPredicate(node: PredicateNode): SQL {
  const parse = (raw: string) => {
    const v = IssueStatusSchema.safeParse(raw);
    if (!v.success) {
      throw ApiError.badRequest(
        `Invalid status '${raw}'. Allowed: ${IssueStatusSchema.options.join(", ")}`,
      );
    }
    return v.data;
  };
  if (node.kind === "compare") {
    if (node.op !== "eq" && node.op !== "neq") {
      throw operatorError(node.field, node.op);
    }
    const value = parse(node.value);
    return node.op === "eq"
      ? eq(issues.status, value)
      : ne(issues.status, value);
  }
  if (node.kind === "in") {
    const values = node.values.map(parse);
    return node.negated
      ? notInArray(issues.status, values)
      : inArray(issues.status, values);
  }
  throw operatorError(node.field, "IS EMPTY");
}

function priorityPredicate(node: PredicateNode): SQL {
  const parse = (raw: string) => {
    const v = IssuePrioritySchema.safeParse(raw);
    if (!v.success) {
      throw ApiError.badRequest(
        `Invalid priority '${raw}'. Allowed: ${IssuePrioritySchema.options.join(", ")}`,
      );
    }
    return v.data;
  };
  if (node.kind === "compare") {
    if (node.op !== "eq" && node.op !== "neq") {
      throw operatorError(node.field, node.op);
    }
    const value = parse(node.value);
    return node.op === "eq"
      ? eq(issues.priority, value)
      : ne(issues.priority, value);
  }
  if (node.kind === "in") {
    const values = node.values.map(parse);
    return node.negated
      ? notInArray(issues.priority, values)
      : inArray(issues.priority, values);
  }
  throw operatorError(node.field, "IS EMPTY");
}

type TextColumn = typeof issues.title | typeof issues.key | typeof issues.description;

function textColumnPredicate(
  node: PredicateNode,
  column: TextColumn,
  opts: { caseSensitive: boolean; nullable?: boolean },
): SQL {
  if (node.kind === "compare") {
    switch (node.op) {
      case "eq":
        return eq(column, node.value);
      case "neq":
        return ne(column, node.value);
      case "contains":
        return ilike(column, `%${escapeLike(node.value)}%`);
      case "notContains":
        return not(ilike(column, `%${escapeLike(node.value)}%`));
      default:
        throw operatorError(node.field, node.op);
    }
  }
  if (node.kind === "in") {
    return node.negated
      ? notInArray(column, node.values)
      : inArray(column, node.values);
  }
  if (!opts.nullable) {
    throw operatorError(node.field, "IS EMPTY");
  }
  return node.negated ? isNotNull(column) : isNull(column);
}

function freeTextPredicate(node: PredicateNode): SQL {
  if (node.kind !== "compare" || (node.op !== "contains" && node.op !== "notContains" && node.op !== "eq")) {
    throw operatorError("text", node.kind === "compare" ? node.op : node.kind);
  }
  const pattern = `%${escapeLike(node.value)}%`;
  const combined = or(
    ilike(issues.title, pattern),
    ilike(issues.description, pattern),
    ilike(issues.key, pattern),
  )!;
  return node.op === "notContains" ? not(combined) : combined;
}

function typeIdPredicate(node: PredicateNode): SQL {
  if (node.kind === "empty") {
    return node.negated ? isNotNull(issues.typeId) : isNull(issues.typeId);
  }
  if (node.kind === "compare") {
    if (node.op === "eq") return eq(issues.typeId, node.value);
    if (node.op === "neq") return ne(issues.typeId, node.value);
    throw operatorError(node.field, node.op);
  }
  return node.negated
    ? notInArray(issues.typeId, node.values)
    : inArray(issues.typeId, node.values);
}

function hasPrPredicate(node: PredicateNode): SQL {
  if (node.kind === "empty") {
    return node.negated ? isNotNull(issues.prUrl) : isNull(issues.prUrl);
  }
  if (node.kind === "compare" && node.op === "eq") {
    const v = node.value.toLowerCase();
    if (v === "true" || v === "yes" || v === "1") return isNotNull(issues.prUrl);
    if (v === "false" || v === "no" || v === "0") return isNull(issues.prUrl);
    throw ApiError.badRequest(`hasPR expects true or false, got '${node.value}'`);
  }
  throw operatorError(node.field, node.kind === "compare" ? node.op : node.kind);
}

type TimestampColumn = typeof issues.createdAt | typeof issues.updatedAt;

function datePredicate(node: PredicateNode, column: TimestampColumn): SQL {
  if (node.kind !== "compare") {
    throw operatorError(node.field, node.kind);
  }
  const date = parseDate(node.value, node.field);
  switch (node.op) {
    case "eq":
      return eq(column, date);
    case "neq":
      return ne(column, date);
    case "lt":
      return lt(column, date);
    case "lte":
      return lte(column, date);
    case "gt":
      return gt(column, date);
    case "gte":
      return gte(column, date);
    default:
      throw operatorError(node.field, node.op);
  }
}

function parseDate(value: string, field: string): Date {
  // Accept YYYY-MM-DD (local midnight UTC) or any ISO-8601 timestamp.
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const iso = dateOnly ? `${value}T00:00:00Z` : value;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    throw ApiError.badRequest(
      `Invalid date for '${field}': '${value}'. Use YYYY-MM-DD or an ISO timestamp.`,
    );
  }
  return d;
}

function escapeLike(value: string): string {
  // ILIKE treats %, _, and \ specially. Escape them so a user search for
  // "100%" matches the literal string and not "anything starting with 100".
  return value.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

function fieldError(field: string, message: string): ApiError {
  return ApiError.badRequest(message, { field });
}

function operatorError(field: string, op: string): ApiError {
  return ApiError.badRequest(`Operator '${op}' is not supported on '${field}'`);
}
