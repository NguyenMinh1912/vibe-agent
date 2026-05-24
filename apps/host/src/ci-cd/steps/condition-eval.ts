/**
 * Tiny expression evaluator for `condition` step `if:` predicates.
 *
 * Grammar (precedence low → high):
 *   expr     := orExpr
 *   orExpr   := andExpr ('||' andExpr)*
 *   andExpr  := notExpr ('&&' notExpr)*
 *   notExpr  := '!' notExpr | cmpExpr
 *   cmpExpr  := primary (('=='|'!='|'<'|'<='|'>'|'>=') primary)?
 *   primary  := literal | ident | '(' expr ')'
 *   literal  := number | string | 'true' | 'false' | 'null'
 *   ident    := word ('.' word)*
 *
 * No function calls, no arithmetic, no member access via `[]` — just
 * dotted identifier resolution against a sandboxed context object.
 * Safe by construction: nothing the evaluator can do escapes the
 * supplied `context`.
 *
 * We hand-roll instead of pulling in jsonata because (a) the use case
 * is narrow, (b) zero new deps, (c) the parser fits in ~200 LOC.
 * If the DSL outgrows this we can swap in jsonata behind the same
 * `evaluate(expression, context)` signature.
 */

export type EvalValue = string | number | boolean | null | undefined;

export type EvalContext = Record<string, unknown>;

export type EvaluationResult =
  | { ok: true; value: boolean }
  | { ok: false; error: string };

export function evaluate(expression: string, context: EvalContext): EvaluationResult {
  let tokens: Token[];
  try {
    tokens = tokenize(expression);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  const parser = new Parser(tokens);
  let ast: Node;
  try {
    ast = parser.parseExpr();
    if (!parser.atEnd()) {
      return { ok: false, error: `unexpected trailing input at position ${parser.position()}` };
    }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
  try {
    return { ok: true, value: toBool(evalNode(ast, context)) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

// ---- Tokenizer ------------------------------------------------------

type Token =
  | { kind: "ident"; value: string; at: number }
  | { kind: "number"; value: number; at: number }
  | { kind: "string"; value: string; at: number }
  | { kind: "bool"; value: boolean; at: number }
  | { kind: "null"; at: number }
  | { kind: "op"; value: Operator; at: number }
  | { kind: "lparen"; at: number }
  | { kind: "rparen"; at: number };

type Operator = "==" | "!=" | "<" | "<=" | ">" | ">=" | "&&" | "||" | "!";

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === " " || c === "\t" || c === "\n" || c === "\r") {
      i++;
      continue;
    }
    if (c === "(") {
      out.push({ kind: "lparen", at: i });
      i++;
      continue;
    }
    if (c === ")") {
      out.push({ kind: "rparen", at: i });
      i++;
      continue;
    }
    if (c === "'" || c === '"') {
      const start = i;
      const quote = c;
      i++;
      let value = "";
      while (i < src.length && src[i] !== quote) {
        if (src[i] === "\\" && i + 1 < src.length) {
          value += src[i + 1];
          i += 2;
        } else {
          value += src[i];
          i++;
        }
      }
      if (i >= src.length) {
        throw new Error(`unterminated string starting at ${start}`);
      }
      i++; // closing quote
      out.push({ kind: "string", value, at: start });
      continue;
    }
    if (isDigit(c) || (c === "-" && i + 1 < src.length && isDigit(src[i + 1]!))) {
      const start = i;
      let s = "";
      if (c === "-") {
        s += c;
        i++;
      }
      while (i < src.length && (isDigit(src[i]!) || src[i] === ".")) {
        s += src[i];
        i++;
      }
      const n = Number(s);
      if (Number.isNaN(n)) {
        throw new Error(`invalid number '${s}' at ${start}`);
      }
      out.push({ kind: "number", value: n, at: start });
      continue;
    }
    if (isIdentStart(c)) {
      const start = i;
      let s = "";
      while (i < src.length && isIdentPart(src[i]!)) {
        s += src[i];
        i++;
      }
      if (s === "true") out.push({ kind: "bool", value: true, at: start });
      else if (s === "false") out.push({ kind: "bool", value: false, at: start });
      else if (s === "null") out.push({ kind: "null", at: start });
      else out.push({ kind: "ident", value: s, at: start });
      continue;
    }
    // Two-char operators.
    if (i + 1 < src.length) {
      const two = src.slice(i, i + 2);
      if (
        two === "==" ||
        two === "!=" ||
        two === "<=" ||
        two === ">=" ||
        two === "&&" ||
        two === "||"
      ) {
        out.push({ kind: "op", value: two as Operator, at: i });
        i += 2;
        continue;
      }
    }
    // Single-char operators.
    if (c === "<" || c === ">" || c === "!") {
      out.push({ kind: "op", value: c as Operator, at: i });
      i++;
      continue;
    }
    throw new Error(`unexpected character '${c}' at position ${i}`);
  }
  return out;
}

function isDigit(c: string): boolean {
  return c >= "0" && c <= "9";
}
function isIdentStart(c: string): boolean {
  return (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || c === "_";
}
function isIdentPart(c: string): boolean {
  return isIdentStart(c) || isDigit(c) || c === ".";
}

// ---- Parser ---------------------------------------------------------

type Node =
  | { kind: "lit"; value: EvalValue }
  | { kind: "ident"; path: string[] }
  | { kind: "not"; expr: Node }
  | { kind: "binop"; op: Operator; left: Node; right: Node };

class Parser {
  private i = 0;
  constructor(private readonly tokens: Token[]) {}

  atEnd(): boolean {
    return this.i >= this.tokens.length;
  }

  position(): number {
    return this.tokens[this.i]?.at ?? -1;
  }

  parseExpr(): Node {
    return this.parseOr();
  }

  private parseOr(): Node {
    let left = this.parseAnd();
    while (this.matchOp("||")) {
      const right = this.parseAnd();
      left = { kind: "binop", op: "||", left, right };
    }
    return left;
  }

  private parseAnd(): Node {
    let left = this.parseNot();
    while (this.matchOp("&&")) {
      const right = this.parseNot();
      left = { kind: "binop", op: "&&", left, right };
    }
    return left;
  }

  private parseNot(): Node {
    if (this.matchOp("!")) {
      return { kind: "not", expr: this.parseNot() };
    }
    return this.parseCmp();
  }

  private parseCmp(): Node {
    const left = this.parsePrimary();
    const op = this.peekOp(["==", "!=", "<", "<=", ">", ">="]);
    if (op) {
      this.i++;
      const right = this.parsePrimary();
      return { kind: "binop", op, left, right };
    }
    return left;
  }

  private parsePrimary(): Node {
    const tok = this.tokens[this.i];
    if (!tok) throw new Error(`unexpected end of expression`);
    if (tok.kind === "lparen") {
      this.i++;
      const inner = this.parseExpr();
      const close = this.tokens[this.i];
      if (!close || close.kind !== "rparen") {
        throw new Error(`expected ')' at position ${this.position()}`);
      }
      this.i++;
      return inner;
    }
    if (tok.kind === "number") {
      this.i++;
      return { kind: "lit", value: tok.value };
    }
    if (tok.kind === "string") {
      this.i++;
      return { kind: "lit", value: tok.value };
    }
    if (tok.kind === "bool") {
      this.i++;
      return { kind: "lit", value: tok.value };
    }
    if (tok.kind === "null") {
      this.i++;
      return { kind: "lit", value: null };
    }
    if (tok.kind === "ident") {
      this.i++;
      return { kind: "ident", path: tok.value.split(".") };
    }
    throw new Error(`unexpected token '${tok.kind}' at position ${tok.at}`);
  }

  private matchOp(op: Operator): boolean {
    const tok = this.tokens[this.i];
    if (tok?.kind === "op" && tok.value === op) {
      this.i++;
      return true;
    }
    return false;
  }

  private peekOp(ops: Operator[]): Operator | null {
    const tok = this.tokens[this.i];
    if (tok?.kind === "op" && ops.includes(tok.value)) return tok.value;
    return null;
  }
}

// ---- Evaluator ------------------------------------------------------

function evalNode(node: Node, ctx: EvalContext): EvalValue {
  switch (node.kind) {
    case "lit":
      return node.value;
    case "ident":
      return resolveIdent(node.path, ctx);
    case "not":
      return !toBool(evalNode(node.expr, ctx));
    case "binop":
      return evalBinop(node, ctx);
  }
}

function evalBinop(
  node: Extract<Node, { kind: "binop" }>,
  ctx: EvalContext,
): EvalValue {
  if (node.op === "&&") {
    const left = toBool(evalNode(node.left, ctx));
    if (!left) return false;
    return toBool(evalNode(node.right, ctx));
  }
  if (node.op === "||") {
    const left = toBool(evalNode(node.left, ctx));
    if (left) return true;
    return toBool(evalNode(node.right, ctx));
  }
  const l = evalNode(node.left, ctx);
  const r = evalNode(node.right, ctx);
  switch (node.op) {
    case "==":
      return looseEquals(l, r);
    case "!=":
      return !looseEquals(l, r);
    case "<":
      return cmpLt(l, r);
    case "<=":
      return cmpLt(l, r) || looseEquals(l, r);
    case ">":
      return cmpLt(r, l);
    case ">=":
      return cmpLt(r, l) || looseEquals(l, r);
    default:
      throw new Error(`unsupported operator ${node.op}`);
  }
}

function resolveIdent(path: string[], ctx: EvalContext): EvalValue {
  let cur: unknown = ctx;
  for (const seg of path) {
    if (cur == null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return toEvalValue(cur);
}

function toEvalValue(x: unknown): EvalValue {
  if (x == null) return x === null ? null : undefined;
  if (typeof x === "string" || typeof x === "number" || typeof x === "boolean") {
    return x;
  }
  // Objects / arrays are treated as "present" — `!truthy(steps.x.output)` works.
  return x as never;
}

function toBool(v: EvalValue): boolean {
  if (v == null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") return v.length > 0;
  return true;
}

function looseEquals(a: EvalValue, b: EvalValue): boolean {
  if (a === null && b === undefined) return true;
  if (a === undefined && b === null) return true;
  if (typeof a === "number" && typeof b === "string") return a === Number(b);
  if (typeof b === "number" && typeof a === "string") return Number(a) === b;
  return a === b;
}

function cmpLt(a: EvalValue, b: EvalValue): boolean {
  if (typeof a === "number" && typeof b === "number") return a < b;
  if (typeof a === "string" && typeof b === "string") return a < b;
  // Cross-type comparisons: try numeric coercion.
  const an = typeof a === "number" ? a : Number(a);
  const bn = typeof b === "number" ? b : Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn)) return an < bn;
  return false;
}
