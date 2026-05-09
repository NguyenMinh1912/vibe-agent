// AST + token types for the JQL-style issue search language.
//
// Pure data — no runtime dependencies — so it is safe to import from both
// the client (for parse-as-you-type feedback) and the server (where the
// AST is compiled to a Drizzle SQL where clause).

export type TokenKind =
  | "ident"
  | "string"
  | "lparen"
  | "rparen"
  | "comma"
  | "eq"
  | "neq"
  | "lt"
  | "lte"
  | "gt"
  | "gte"
  | "tilde"
  | "ntilde"
  | "kw_and"
  | "kw_or"
  | "kw_not"
  | "kw_in"
  | "kw_is"
  | "kw_empty"
  | "kw_null";

export type Token = {
  kind: TokenKind;
  // The original text of the token. For string tokens, this is the
  // *unescaped* contents of the quoted literal — quotes and escape
  // sequences are removed by the tokenizer.
  text: string;
  // 0-based offset into the source string. Used for error messages.
  start: number;
  end: number;
};

export type ComparisonOp =
  | "eq"
  | "neq"
  | "lt"
  | "lte"
  | "gt"
  | "gte"
  | "contains"
  | "notContains";

export type PredicateNode =
  | {
      type: "predicate";
      kind: "compare";
      field: string;
      op: ComparisonOp;
      value: string;
    }
  | {
      type: "predicate";
      kind: "in";
      field: string;
      negated: boolean;
      values: string[];
    }
  | {
      type: "predicate";
      kind: "empty";
      field: string;
      negated: boolean;
    };

export type Ast =
  | PredicateNode
  | { type: "and"; left: Ast; right: Ast }
  | { type: "or"; left: Ast; right: Ast }
  | { type: "not"; expr: Ast };

export class JqlParseError extends Error {
  readonly position: number;
  constructor(message: string, position: number) {
    super(message);
    this.name = "JqlParseError";
    this.position = position;
  }
}
