import { JqlParseError, type Token, type TokenKind } from "./types";

const KEYWORDS: Record<string, TokenKind> = {
  AND: "kw_and",
  OR: "kw_or",
  NOT: "kw_not",
  IN: "kw_in",
  IS: "kw_is",
  EMPTY: "kw_empty",
  NULL: "kw_null",
};

function isIdentStart(c: string): boolean {
  return /[A-Za-z_]/.test(c);
}

function isIdentPart(c: string): boolean {
  // Allow letters, digits, underscore, hyphen, dot, colon, slash so that
  // values like "VIBE-16", "2024-01-01", "12:30", "feature/x" work as
  // bareword tokens without needing quotes.
  return /[A-Za-z0-9_\-.:/]/.test(c);
}

export function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const c = input[i]!;

    if (/\s/.test(c)) {
      i++;
      continue;
    }

    const start = i;

    if (c === "(") {
      tokens.push({ kind: "lparen", text: "(", start, end: ++i });
      continue;
    }
    if (c === ")") {
      tokens.push({ kind: "rparen", text: ")", start, end: ++i });
      continue;
    }
    if (c === ",") {
      tokens.push({ kind: "comma", text: ",", start, end: ++i });
      continue;
    }

    if (c === "=") {
      tokens.push({ kind: "eq", text: "=", start, end: ++i });
      continue;
    }
    if (c === "!") {
      const next = input[i + 1];
      if (next === "=") {
        tokens.push({ kind: "neq", text: "!=", start, end: i + 2 });
        i += 2;
        continue;
      }
      if (next === "~") {
        tokens.push({ kind: "ntilde", text: "!~", start, end: i + 2 });
        i += 2;
        continue;
      }
      throw new JqlParseError(`Unexpected character '!'`, start);
    }
    if (c === "<") {
      if (input[i + 1] === "=") {
        tokens.push({ kind: "lte", text: "<=", start, end: i + 2 });
        i += 2;
      } else {
        tokens.push({ kind: "lt", text: "<", start, end: ++i });
      }
      continue;
    }
    if (c === ">") {
      if (input[i + 1] === "=") {
        tokens.push({ kind: "gte", text: ">=", start, end: i + 2 });
        i += 2;
      } else {
        tokens.push({ kind: "gt", text: ">", start, end: ++i });
      }
      continue;
    }
    if (c === "~") {
      tokens.push({ kind: "tilde", text: "~", start, end: ++i });
      continue;
    }

    if (c === '"' || c === "'") {
      const quote = c;
      i++;
      let value = "";
      while (i < n) {
        const ch = input[i]!;
        if (ch === "\\" && i + 1 < n) {
          const esc = input[i + 1]!;
          // Minimal escape handling — enough to embed the quote char and
          // backslash; everything else passes through verbatim so users
          // don't have to remember a long escape table.
          if (esc === quote || esc === "\\") {
            value += esc;
            i += 2;
            continue;
          }
          value += ch;
          i++;
          continue;
        }
        if (ch === quote) {
          i++;
          tokens.push({ kind: "string", text: value, start, end: i });
          break;
        }
        value += ch;
        i++;
      }
      if (tokens.length === 0 || tokens[tokens.length - 1]!.start !== start) {
        throw new JqlParseError("Unterminated string literal", start);
      }
      continue;
    }

    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n && isIdentPart(input[j]!)) j++;
      const text = input.slice(i, j);
      const upper = text.toUpperCase();
      const kw = KEYWORDS[upper];
      tokens.push({
        kind: kw ?? "ident",
        text: kw ? upper : text,
        start: i,
        end: j,
      });
      i = j;
      continue;
    }

    // Bareword starting with a digit — useful for plain dates like
    // 2024-01-01 entered without quotes.
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < n && isIdentPart(input[j]!)) j++;
      tokens.push({
        kind: "ident",
        text: input.slice(i, j),
        start: i,
        end: j,
      });
      i = j;
      continue;
    }

    throw new JqlParseError(`Unexpected character '${c}'`, start);
  }

  return tokens;
}
