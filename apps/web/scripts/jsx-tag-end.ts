/**
 * Leitor de JSX das travas de código-fonte (`ui-field-legend.test.ts`, `ui-form-button-size.test.ts`, `ui-pattern-rules.test.ts`, `alert-icon.test.ts`): acha o `>`
 * que fecha uma tag aberta, as regiões `{...}` de um trecho e as que são filhas de um elemento (`jsxChildBraces`). Um `>` dentro de aspas, de crases (com `${...}` aninhado, que pode ter outras aspas e
 * crases) ou de chaves de JSX (`has-[>svg]:pl-0`, `a > b`, `=>`) não a fecha. `commentRanges` e `blankComments` apagam só o
 * comentário que é código, não o `//` de texto de elemento (`ui-no-locale-number.test.ts`, `ui-success-alert-rules.test.ts`).
 *
 * Dentro de `{...}` o texto de um elemento JSX (`{a ? <><Icon /> d'água</> : null}`) é lido como texto: o apóstrofo
 * dele não abre string. O leitor só reconhece o elemento em posição de expressão (depois de `(`, `?`, `:`, `=>`,
 * `&&`, `return`...), nunca depois de um identificador (`a < b`, `useState<string>`), e um elemento que não fecha volta
 * a ser lido como código.
 */

const QUOTES = new Set(['"', "'"]);
const EXPRESSION_BEFORE_ELEMENT = new Set([
  "(",
  ",",
  "?",
  ":",
  "=",
  "&",
  "|",
  "{",
  "[",
  ";",
  "!",
]);
const ELEMENT_START = /[A-Za-z_$>]/;
const ELEMENT_NAME = /^[\w.$:-]*/;
const RETURN_BEFORE = /(?:^|[^\w$])return$/;
const WHITESPACE = /\s/;

type Ranges = [number, number][];

/** Where `commentRanges` collects the comments that are code; undefined outside it. */
let commentList: Ranges | undefined;

/** The `<` that `commentRanges` already tried as an element and found unclosed (a generic type `: <T>(…) =>`), so nested attempts do not read the same text again and again. */
let failedElements: Set<number> | undefined;

/** Where `jsxChildBraces` collects the `{...}` that are children of an element; undefined outside it. */
let childBraces: Ranges | undefined;

/**
 * Index just after the closing quote of the string that opens at `at`.
 * With `backslashEscapes` (a JS string, inside `{...}`) the string does not cross a line break (no string in
 * `apps/web/src` does), so a lone apostrophe, such as in a `// don't` comment, stops at the end of its line instead of
 * swallowing text up to the next equal quote: the index of the line break is returned. A backslash line continuation
 * inside such a string ends it too.
 * Without it (a JSX attribute value) a backslash is an ordinary character, the next equal quote closes the value and
 * the value may span lines, as JSX allows.
 */
function skipQuoted(
  source: string,
  at: number,
  backslashEscapes: boolean
): number {
  const quote = source[at];
  if (!backslashEscapes) {
    const close = source.indexOf(quote ?? "", at + 1);
    return close === -1 ? source.length : close + 1;
  }
  let cursor = at + 1;
  while (cursor < source.length) {
    const ch = source[cursor];
    if (ch === "\n") {
      return cursor;
    }
    if (ch === "\\" && source[cursor + 1] !== "\n") {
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

/** True when the `<` at `at` opens a JSX element in code: it is followed by a name or `>` and comes where an expression starts. */
function opensElement(source: string, at: number): boolean {
  if (!ELEMENT_START.test(source[at + 1] ?? "")) {
    return false;
  }
  let before = at - 1;
  while (before >= 0 && WHITESPACE.test(source[before] ?? "")) {
    before -= 1;
  }
  if (before < 0) {
    return true;
  }
  const last = source[before] ?? "";
  if (EXPRESSION_BEFORE_ELEMENT.has(last)) {
    return true;
  }
  if (last === ">") {
    return source[before - 1] === "=";
  }
  return RETURN_BEFORE.test(source.slice(Math.max(0, before - 6), before + 1));
}

/** The tag name of the element that opens at `at`: empty for a fragment. */
const nameOf = (source: string, at: number) =>
  ELEMENT_NAME.exec(source.slice(at + 1, at + 80))?.[0] ?? "";

/** Index just after the element that opens at `at`, its text read as text, or null when it never closes (then the `<` was code and the ranges the attempt found are dropped, since the code is read again). */
function skipElement(
  source: string,
  at: number,
  ranges: Ranges | undefined
): number | null {
  if (failedElements?.has(at)) {
    return null;
  }
  const found = ranges?.length ?? 0;
  const foundChildren = childBraces?.length ?? 0;
  const foundComments = commentList?.length ?? 0;
  const end = readElement(source, at, ranges);
  if (end === null && ranges) {
    ranges.length = found;
  }
  if (end === null && childBraces) {
    childBraces.length = foundChildren;
  }
  if (end === null && commentList) {
    commentList.length = foundComments;
  }
  if (end === null) {
    failedElements?.add(at);
  }
  return end;
}

function readElement(
  source: string,
  at: number,
  ranges: Ranges | undefined
): number | null {
  const end = tagEnd(source, at + 1, ranges);
  if (source[end] !== ">") {
    return null;
  }
  if (source[end - 1] === "/" && end - 1 > at) {
    return end + 1;
  }
  let cursor = end + 1;
  while (cursor < source.length) {
    const ch = source[cursor];
    if (ch === "{") {
      const next = skipBraces(source, cursor, ranges);
      childBraces?.push([cursor, next - 1]);
      cursor = next;
    } else if (ch === "<" && source[cursor + 1] === "/") {
      const close = source.indexOf(">", cursor);
      const closing = source.slice(cursor + 2, close).trim();
      return close === -1 || closing !== nameOf(source, at) ? null : close + 1;
    } else if (ch === "<" && ELEMENT_START.test(source[cursor + 1] ?? "")) {
      cursor = skipElement(source, cursor, ranges) ?? cursor + 1;
    } else {
      cursor += 1;
    }
  }
  return null;
}

/** Where the string, template or element that opens at `at` ends, or null when `at` opens none of them. */
function skipCodeLiteral(
  source: string,
  at: number,
  ranges: Ranges | undefined
): number | null {
  const ch = source[at] ?? "";
  if (QUOTES.has(ch)) {
    return skipQuoted(source, at, true);
  }
  if (ch === "`") {
    return skipTemplate(source, at);
  }
  if (ch === "<" && opensElement(source, at)) {
    return skipElement(source, at, ranges) ?? at + 1;
  }
  return null;
}

/** Index just after the `}` that matches the `{` at `at`; each `{...}` met, nested ones included, is added to `ranges` as `[open, close]`. */
function skipBraces(
  source: string,
  at: number,
  ranges?: Ranges | undefined
): number {
  const opens: number[] = [];
  let cursor = at;
  while (cursor < source.length) {
    const comment = noteComment(source, cursor);
    if (comment !== null) {
      cursor = comment;
      continue;
    }
    const skipped = skipCodeLiteral(source, cursor, ranges);
    if (skipped !== null) {
      cursor = skipped;
      continue;
    }
    const ch = source[cursor];
    cursor += 1;
    if (ch === "{") {
      opens.push(cursor - 1);
    } else if (ch === "}") {
      const start = opens.pop();
      if (start !== undefined) {
        ranges?.push([start, cursor - 1]);
      }
      if (opens.length === 0) {
        return cursor;
      }
    }
  }
  return source.length;
}

/** Index just after the comment that opens at `at`, or null when `at` opens none. */
function skipComment(source: string, at: number): number | null {
  if (source[at] !== "/") {
    return null;
  }
  const next = source[at + 1];
  const close =
    next === "/" ? source.indexOf("\n", at) : source.indexOf("*/", at + 2);
  if (next !== "/" && next !== "*") {
    return null;
  }
  if (close === -1) {
    return source.length;
  }
  return next === "/" ? close : close + 2;
}

/** Like `skipComment`, and records the comment in `commentList` when `commentRanges` is collecting; a `//` right after a backslash is the end of a regex, not a comment. */
function noteComment(source: string, at: number): number | null {
  if (!commentList || (source[at] === "/" && source[at - 1] === "\\")) {
    return null;
  }
  const end = skipComment(source, at);
  if (end !== null) {
    commentList.push([at, end]);
  }
  return end;
}

/** Index of the `>` that closes the tag whose name ends before `from`; the last index of the source if it never closes. */
function tagEnd(source: string, from: number, ranges: Ranges | undefined) {
  let cursor = from;
  while (cursor < source.length) {
    const ch = source[cursor] ?? "";
    if (ch === ">") {
      return cursor;
    }
    if (QUOTES.has(ch)) {
      cursor = skipQuoted(source, cursor, false);
    } else if (ch === "`") {
      cursor = skipTemplate(source, cursor);
    } else if (ch === "{") {
      cursor = skipBraces(source, cursor, ranges);
    } else {
      cursor =
        noteComment(source, cursor) ??
        skipComment(source, cursor) ??
        cursor + 1;
    }
  }
  return source.length - 1;
}

/** Index of the `>` that closes the tag whose name ends before `from`; the last index of the source if the tag never closes. */
export function jsxTagEnd(source: string, from: number): number {
  return tagEnd(source, from, undefined);
}

/**
 * The `{...}` regions of a JSX text, as `[open, close]` ranges, the nested ones too: what sits inside is chosen by a
 * condition, not drawn always. A brace inside a string or a template does not count, and the text of an element is
 * text, so `d'água` neither opens a string nor hides a `}`.
 */
export function braceRanges(text: string): Ranges {
  const ranges: Ranges = [];
  let cursor = 0;
  while (cursor < text.length) {
    const ch = text[cursor];
    if (ch === "{") {
      cursor = skipBraces(text, cursor, ranges);
    } else if (ch === "<" && ELEMENT_START.test(text[cursor + 1] ?? "")) {
      cursor = tagEnd(text, cursor + 1, ranges) + 1;
    } else {
      cursor += 1;
    }
  }
  return ranges;
}

/**
 * The `{...}` that are children of a JSX element in a source of code (comments already blanked), as `[open, close]`
 * ranges, the ones nested in another child too: the expressions that draw text in the page. A brace that is the value
 * of an attribute, a function body, an object or a block is not one, though an element inside it has its own.
 */
export function jsxChildBraces(code: string): Ranges {
  const found: Ranges = [];
  childBraces = found;
  try {
    let cursor = 0;
    while (cursor < code.length) {
      cursor = skipCodeLiteral(code, cursor, undefined) ?? cursor + 1;
    }
  } finally {
    childBraces = undefined;
  }
  return found;
}

/**
 * The comments of a source of code as `[start, end)` ranges. `//` and `/*` are comments only in code (also inside the
 * `{...}` and the tags of an element): in the text of an element they are text (`<a>https://x</a>`, `<p>a // b</p>`),
 * so the rest of the line is not a comment there.
 */
export function commentRanges(source: string): Ranges {
  const found: Ranges = [];
  commentList = found;
  failedElements = new Set();
  try {
    let cursor = 0;
    while (cursor < source.length) {
      cursor =
        noteComment(source, cursor) ??
        skipCodeLiteral(source, cursor, undefined) ??
        cursor + 1;
    }
  } finally {
    commentList = undefined;
    failedElements = undefined;
  }
  return found;
}

/** The source with each comment turned into spaces (newlines stay) and the text of strings and elements untouched. */
export function blankComments(source: string): string {
  let out = "";
  let from = 0;
  for (const [start, end] of commentRanges(source)) {
    out +=
      source.slice(from, start) +
      source.slice(start, end).replace(/[^\n]/g, " ");
    from = end;
  }
  return out + source.slice(from);
}
