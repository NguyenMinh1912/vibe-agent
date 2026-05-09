import { tokenize } from "./tokenize";
import {
  type Ast,
  type ComparisonOp,
  JqlParseError,
  type PredicateNode,
  type Token,
} from "./types";

class Parser {
  private pos = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly source: string,
  ) {}

  parse(): Ast {
    const expr = this.parseOr();
    if (this.pos < this.tokens.length) {
      const tok = this.tokens[this.pos]!;
      throw new JqlParseError(
        `Unexpected token '${tok.text}'`,
        tok.start,
      );
    }
    return expr;
  }

  private peek(offset = 0): Token | undefined {
    return this.tokens[this.pos + offset];
  }

  private consume(): Token {
    const tok = this.tokens[this.pos];
    if (!tok) {
      throw new JqlParseError("Unexpected end of input", this.source.length);
    }
    this.pos++;
    return tok;
  }

  private expect(kind: Token["kind"], label?: string): Token {
    const tok = this.peek();
    if (!tok) {
      throw new JqlParseError(
        `Expected ${label ?? kind} but reached end of input`,
        this.source.length,
      );
    }
    if (tok.kind !== kind) {
      throw new JqlParseError(
        `Expected ${label ?? kind} but found '${tok.text}'`,
        tok.start,
      );
    }
    this.pos++;
    return tok;
  }

  private parseOr(): Ast {
    let left = this.parseAnd();
    while (this.peek()?.kind === "kw_or") {
      this.consume();
      const right = this.parseAnd();
      left = { type: "or", left, right };
    }
    return left;
  }

  private parseAnd(): Ast {
    let left = this.parseNot();
    while (this.peek()?.kind === "kw_and") {
      this.consume();
      const right = this.parseNot();
      left = { type: "and", left, right };
    }
    return left;
  }

  private parseNot(): Ast {
    if (this.peek()?.kind === "kw_not") {
      this.consume();
      return { type: "not", expr: this.parseNot() };
    }
    return this.parseAtom();
  }

  private parseAtom(): Ast {
    const tok = this.peek();
    if (!tok) {
      throw new JqlParseError(
        "Expected an expression",
        this.source.length,
      );
    }
    if (tok.kind === "lparen") {
      this.consume();
      const expr = this.parseOr();
      this.expect("rparen", "')'");
      return expr;
    }
    // A bare quoted string is sugar for `text ~ "<string>"`. Lets users
    // write `"login bug" AND priority = high`.
    if (tok.kind === "string") {
      this.consume();
      return {
        type: "predicate",
        kind: "compare",
        field: "text",
        op: "contains",
        value: tok.text,
      };
    }
    if (tok.kind !== "ident") {
      throw new JqlParseError(
        `Expected a field name but found '${tok.text}'`,
        tok.start,
      );
    }
    return this.parsePredicate();
  }

  private parsePredicate(): PredicateNode {
    const fieldTok = this.expect("ident", "field name");
    const field = fieldTok.text;
    const opTok = this.peek();
    // Bareword with nothing operator-like after it → treat the word as a
    // free-text token, so `bug AND priority = high` is parseable.
    if (
      !opTok ||
      opTok.kind === "kw_and" ||
      opTok.kind === "kw_or" ||
      opTok.kind === "rparen"
    ) {
      return {
        type: "predicate",
        kind: "compare",
        field: "text",
        op: "contains",
        value: field,
      };
    }

    switch (opTok.kind) {
      case "eq":
      case "neq":
      case "lt":
      case "lte":
      case "gt":
      case "gte":
      case "tilde":
      case "ntilde": {
        this.consume();
        const value = this.expectValue();
        return {
          type: "predicate",
          kind: "compare",
          field,
          op: tokenKindToCompareOp(opTok.kind),
          value,
        };
      }
      case "kw_in": {
        this.consume();
        const values = this.parseValueList();
        return {
          type: "predicate",
          kind: "in",
          field,
          negated: false,
          values,
        };
      }
      case "kw_not": {
        this.consume();
        this.expect("kw_in", "'IN'");
        const values = this.parseValueList();
        return {
          type: "predicate",
          kind: "in",
          field,
          negated: true,
          values,
        };
      }
      case "kw_is": {
        this.consume();
        let negated = false;
        if (this.peek()?.kind === "kw_not") {
          negated = true;
          this.consume();
        }
        const next = this.peek();
        if (!next || (next.kind !== "kw_empty" && next.kind !== "kw_null")) {
          throw new JqlParseError(
            "Expected 'EMPTY' or 'NULL' after 'IS'",
            next?.start ?? this.source.length,
          );
        }
        this.consume();
        return {
          type: "predicate",
          kind: "empty",
          field,
          negated,
        };
      }
      default:
        throw new JqlParseError(
          `Expected an operator after '${field}' but found '${opTok.text}'`,
          opTok.start,
        );
    }
  }

  private expectValue(): string {
    const tok = this.peek();
    if (!tok) {
      throw new JqlParseError("Expected a value", this.source.length);
    }
    if (tok.kind !== "ident" && tok.kind !== "string") {
      throw new JqlParseError(
        `Expected a value but found '${tok.text}'`,
        tok.start,
      );
    }
    this.consume();
    return tok.text;
  }

  private parseValueList(): string[] {
    this.expect("lparen", "'('");
    const values: string[] = [];
    if (this.peek()?.kind !== "rparen") {
      values.push(this.expectValue());
      while (this.peek()?.kind === "comma") {
        this.consume();
        values.push(this.expectValue());
      }
    }
    this.expect("rparen", "')'");
    if (values.length === 0) {
      throw new JqlParseError(
        "Value list must contain at least one value",
        this.source.length,
      );
    }
    return values;
  }
}

function tokenKindToCompareOp(kind: Token["kind"]): ComparisonOp {
  switch (kind) {
    case "eq":
      return "eq";
    case "neq":
      return "neq";
    case "lt":
      return "lt";
    case "lte":
      return "lte";
    case "gt":
      return "gt";
    case "gte":
      return "gte";
    case "tilde":
      return "contains";
    case "ntilde":
      return "notContains";
    default:
      throw new Error(`Not a comparison op: ${kind}`);
  }
}

// True when the input contains no JQL-style operator tokens, so the user
// is most likely typing free text. Used to opt into a "type words → search
// title/description/key" shortcut without forcing JQL syntax.
const FREE_TEXT_RE = /[=<>~()]|\b(AND|OR|NOT|IN|IS|EMPTY|NULL)\b/i;

export function looksLikeFreeText(input: string): boolean {
  return input.trim().length > 0 && !FREE_TEXT_RE.test(input);
}

// Parse a JQL-style query string into an AST. Empty / whitespace-only
// input returns null (= no filter). When the input has no operators it is
// treated as a free-text search across title, description, and key —
// equivalent to `text ~ "<input>"` — so casual users don't need to learn
// the syntax.
export function parseIssueQuery(input: string): Ast | null {
  const trimmed = input.trim();
  if (trimmed.length === 0) return null;

  if (looksLikeFreeText(trimmed)) {
    return {
      type: "predicate",
      kind: "compare",
      field: "text",
      op: "contains",
      value: trimmed,
    };
  }

  const tokens = tokenize(trimmed);
  if (tokens.length === 0) return null;
  return new Parser(tokens, trimmed).parse();
}
