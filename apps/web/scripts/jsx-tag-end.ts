/**
 * Leitor de tags JSX das travas de código-fonte (`ui-field-legend.test.ts`, `ui-form-button-size.test.ts`, `ui-pattern-rules.test.ts`): acha o `>`
 * que fecha uma tag aberta. Um `>` dentro de aspas, de crases (com `${...}` aninhado, que pode ter outras aspas e
 * crases) ou de chaves de JSX (`has-[>svg]:pl-0`, `a > b`, `=>`) não a fecha.
 */

const QUOTES = new Set(['"', "'"]);

/**
 * Index just after the closing quote of the string that opens at `at`. A single or double quoted string does not cross a
 * line break (no string in `apps/web/src` does), so a lone apostrophe, such as in a `// don't` comment, stops at the end
 * of its line instead of swallowing text up to the next equal quote: the index of the line break is returned. A backslash
 * line continuation inside such a string ends it too.
 * `backslashEscapes` is true for a JS string (inside `{...}`) and false for a JSX attribute value, where a backslash is
 * an ordinary character and the next quote closes the value.
 */
function skipQuoted(
  source: string,
  at: number,
  backslashEscapes: boolean
): number {
  const quote = source[at];
  let cursor = at + 1;
  while (cursor < source.length) {
    const ch = source[cursor];
    if (ch === "\n") {
      return cursor;
    }
    if (backslashEscapes && ch === "\\" && source[cursor + 1] !== "\n") {
      cursor += 2;
    } else if (ch === quote) {
      return cursor + 1;
    } else {
      cursor += 1;
    }
  }
  return source.length;
}

/** Index just after the template literal that opens at `at`, whose `${...}` may hold more strings and templates. */
function skipTemplate(source: string, at: number): number {
  let cursor = at + 1;
  while (cursor < source.length) {
    const ch = source[cursor];
    if (ch === "\\") {
      cursor += 2;
    } else if (ch === "`") {
      return cursor + 1;
    } else if (ch === "$" && source[cursor + 1] === "{") {
      cursor = skipBraces(source, cursor + 1);
    } else {
      cursor += 1;
    }
  }
  return source.length;
}

/** Index just after the string or template literal that opens at `at` (a quote or a backtick), or the line break that ends an unclosed quoted string; `at + 1` for any other character. */
export function skipLiteral(source: string, at: number): number {
  const ch = source[at] ?? "";
  if (QUOTES.has(ch)) {
    return skipQuoted(source, at, true);
  }
  return ch === "`" ? skipTemplate(source, at) : at + 1;
}

/** Index just after the `}` that matches the `{` at `at`. */
function skipBraces(source: string, at: number): number {
  let depth = 0;
  let cursor = at;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    if (QUOTES.has(ch)) {
      cursor = skipQuoted(source, cursor, true);
    } else if (ch === "`") {
      cursor = skipTemplate(source, cursor);
    } else {
      cursor += 1;
      if (ch === "{") {
        depth += 1;
      } else if (ch === "}") {
        depth -= 1;
        if (depth === 0) {
          return cursor;
        }
      }
    }
  }
  return source.length;
}

/** Index of the `>` that closes the tag whose name ends before `from`; the last index of the source if the tag never closes. */
export function jsxTagEnd(source: string, from: number): number {
  let cursor = from;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    if (QUOTES.has(ch)) {
      cursor = skipQuoted(source, cursor, false);
    } else if (ch === "`") {
      cursor = skipTemplate(source, cursor);
    } else if (ch === "{") {
      cursor = skipBraces(source, cursor);
    } else if (ch === ">") {
      return cursor;
    } else {
      cursor += 1;
    }
  }
  return source.length - 1;
}
