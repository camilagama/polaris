import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SESSION_ENDED_HINT, SESSION_ENDED_TITLE } from "./session-ended-text";

const SOURCE_FILE = /\.(ts|tsx)$/;
const TEST_FILE = /\.test\.(ts|tsx)$/;
const TITLE_TEXT = SESSION_ENDED_TITLE.toLowerCase();
const OLD_TEXT = "sessão não está ativa";
const SOURCE_ROOT = fileURLToPath(new URL("..", import.meta.url));
const THIS_FILE = fileURLToPath(import.meta.url);
const OPEN = ["$", "{"].join("");
const TEXT_MODULE = fileURLToPath(
  new URL("session-ended-text.ts", import.meta.url)
);

interface Scan {
  end: number;
  text: string;
}

const REGEX_PRECEDERS = "(,=:[!&|?{};+-*%~^";
const REGEX_FLAG = /[a-z]/i;
const WHITESPACE = /\s/;
const REGEX_KEYWORD =
  /(?:^|[^\w$])(?:return|typeof|case|in|of|delete|void|throw|new|else|do|yield|await)$/;

function quotedEnd(source: string, start: number): number {
  const quote = source[start];
  for (let index = start + 1; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\\") {
      index += 1;
    } else if (char === quote) {
      return index + 1;
    } else if (char === "\n") {
      return -1;
    }
  }
  return -1;
}

function regexEnd(source: string, start: number): number {
  let inClass = false;
  for (let index = start + 1; index < source.length; index += 1) {
    const char = source[index];
    if (char === "\n") {
      return -1;
    }
    if (char === "\\") {
      index += 1;
    } else if (char === "[") {
      inClass = true;
    } else if (char === "]") {
      inClass = false;
    } else if (char === "/" && !inClass) {
      let end = index + 1;
      while (REGEX_FLAG.test(source[end] ?? "")) {
        end += 1;
      }
      return end;
    }
  }
  return -1;
}

function startsRegex(tail: string): boolean {
  if (tail === "") {
    return true;
  }
  return (
    REGEX_PRECEDERS.includes(tail.slice(-1)) ||
    tail.endsWith("=>") ||
    REGEX_KEYWORD.test(tail)
  );
}

function scanTemplate(source: string, start: number): Scan {
  let text = "`";
  let index = start + 1;
  while (index < source.length) {
    const char = source[index];
    if (char === "\\") {
      text += source.slice(index, index + 2);
      index += 2;
    } else if (char === "`") {
      return { end: index + 1, text: `${text}\`` };
    } else if (char === "$" && source[index + 1] === "{") {
      const inner = scanCode(source, index + 2, true);
      text += `\${${inner.text}`;
      index = inner.end;
    } else {
      text += char;
      index += 1;
    }
  }
  return { end: index, text };
}

function literalEnd(source: string, index: number, tail: string): number {
  const char = source[index];
  if (char !== "/") {
    return quotedEnd(source, index);
  }
  if (tail.endsWith("}") && source[index + 1] === ">") {
    return -1;
  }
  return startsRegex(tail) ? regexEnd(source, index) : -1;
}

function braceStep(char: string): number {
  if (char === "{") {
    return 1;
  }
  return char === "}" ? -1 : 0;
}

function scanCode(source: string, start: number, untilBrace: boolean): Scan {
  let text = "";
  let tail = "";
  let depth = 0;
  let index = start;
  while (index < source.length) {
    const char = source[index] ?? "";
    const next = source[index + 1];
    if (char === "/" && next === "*") {
      const close = source.indexOf("*/", index + 2);
      index = close === -1 ? source.length : close + 2;
    } else if (char === "/" && next === "/") {
      const close = source.indexOf("\n", index);
      index = close === -1 ? source.length : close;
    } else if (char === "}" && untilBrace && depth === 0) {
      return { end: index + 1, text: `${text}}` };
    } else if (char === "`") {
      const template = scanTemplate(source, index);
      text += template.text;
      tail = "x";
      index = template.end;
    } else if (char === '"' || char === "'" || char === "/") {
      const end = literalEnd(source, index, tail);
      const length = end === -1 ? 1 : end - index;
      text += source.slice(index, index + length);
      tail = end === -1 && char === "/" ? "/" : "x";
      index += length;
    } else {
      depth += braceStep(char);
      text += char;
      tail = WHITESPACE.test(char) ? tail : `${tail}${char}`.slice(-12);
      index += 1;
    }
  }
  return { end: index, text };
}

function withoutComments(source: string): string {
  return scanCode(source, 0, false).text;
}

function writingTheTitle(files: string[], read: (file: string) => string) {
  return files.filter(
    (file) =>
      file !== TEXT_MODULE &&
      !TEST_FILE.test(file) &&
      withoutComments(read(file)).toLowerCase().includes(TITLE_TEXT)
  );
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    return SOURCE_FILE.test(entry.name) ? [path] : [];
  });
}

describe("the session-ended sentence", () => {
  it("is the one the corte asks for", () => {
    expect(`${SESSION_ENDED_TITLE}. ${SESSION_ENDED_HINT}`).toBe(
      "Sua sessão acabou. Entre de novo para continuar."
    );
  });

  it("is the only wording left in the app: the old loose text is gone (AC-17)", () => {
    const stillThere = sourceFiles(SOURCE_ROOT).filter(
      (file) =>
        file !== THIS_FILE &&
        readFileSync(file, "utf8").toLowerCase().includes(OLD_TEXT)
    );
    expect(stillThere).toEqual([]);
  });

  it("no production file writes the title outside session-ended-text.ts", () => {
    expect(
      writingTheTitle(sourceFiles(SOURCE_ROOT), (file) =>
        readFileSync(file, "utf8")
      )
    ).toEqual([]);
  });

  it("names the file that writes the title by hand, and skips comments, tests and the text module", () => {
    const files: Record<string, string> = {
      "/src/app-shell/app-shell.tsx": 'const X = "Sua sessão acabou. Abrindo";',
      "/src/app-shell/notice.tsx": '<Alert aria-label="sua SESSÃO acabou" />',
      "/src/lib/marker.ts":
        '/** says "Sua sessão acabou" */\n// "Sua sessão acabou"\nexport const A = 1;',
      "/src/lib/notice.test.tsx": 'expect(x).toBe("Sua sessão acabou");',
      "/src/server/app.ts":
        'app.use("/rpc/*", a);\nconst t = "Sua sessão acabou";\n/* c */',
      "/src/server/line.ts": 'const p = "a//b", t = "Sua sessão acabou";',
      [TEXT_MODULE]: 'export const T = "Sua sessão acabou";',
    };
    expect(
      writingTheTitle(Object.keys(files), (file) => files[file] ?? "")
    ).toEqual([
      "/src/app-shell/app-shell.tsx",
      "/src/app-shell/notice.tsx",
      "/src/server/app.ts",
      "/src/server/line.ts",
    ]);
  });

  it("does not let a regex literal with a quote open a string that eats the comment after it", () => {
    const files: Record<string, string> = {
      "/src/lib/quote.ts":
        'const quote = /"/, ok = 1; // diz "Sua sessão acabou"\nexport { quote, ok };',
      "/src/lib/divide.ts":
        'const half = total / 2; // "Sua sessão acabou"\nconst r = x / 3;',
      "/src/lib/after-return.ts":
        'const f = () => { return /"/; }; // "Sua sessão acabou"',
      "/src/lib/arrow.ts":
        'const f = (s) => /"/.test(s); // "Sua sessão acabou"',
      "/src/lib/class.ts": 'const c = /[/"]/; // "Sua sessão acabou"',
      "/src/lib/real.tsx":
        'const a = <b>x</b>; const c = /"/, t = "Sua sessão acabou";',
    };
    expect(
      writingTheTitle(Object.keys(files), (file) => files[file] ?? "")
    ).toEqual(["/src/lib/real.tsx"]);
  });

  it("does not open a regex at the / of a JSX tag (</p>, />) that follows a }", () => {
    const files: Record<string, string> = {
      "/src/lib/closing.tsx": '<p>{x}</p>; // "Sua sessão acabou"',
      "/src/lib/real-after-tag.tsx":
        '<p>{x}</p>; const t = "Sua sessão acabou";',
      "/src/lib/self-closing-tight.tsx": '<Foo a={b}/>; // "Sua sessão acabou"',
      "/src/lib/self-closing.tsx": '<Foo a={b} />; // "Sua sessão acabou"',
    };
    expect(
      writingTheTitle(Object.keys(files), (file) => files[file] ?? "")
    ).toEqual(["/src/lib/real-after-tag.tsx"]);
  });

  it("still reads a regex after a } or a keyword as a regex", () => {
    const files: Record<string, string> = {
      "/src/lib/after-block.ts":
        'if (a) {}\n/"/.test(s); // "Sua sessão acabou"',
      "/src/lib/after-keyword.ts":
        'const f = () => { throw /"/; }; // "Sua sessão acabou"',
      "/src/lib/in-template.ts": `const a = \`${OPEN}/"/.source}\`; // "Sua sessão acabou"`,
    };
    expect(
      writingTheTitle(Object.keys(files), (file) => files[file] ?? "")
    ).toEqual([]);
  });

  it("reads a template nested in a template, so a // inside it does not hide what follows", () => {
    const files: Record<string, string> = {
      "/src/lib/nested.ts": `const a = \`${OPEN}\`//\`}\`; const t = "Sua sessão acabou";`,
      "/src/lib/commented.ts": `const a = \`${OPEN}b /* "Sua sessão acabou" */}\`;`,
    };
    expect(
      writingTheTitle(Object.keys(files), (file) => files[file] ?? "")
    ).toEqual(["/src/lib/nested.ts"]);
  });
});
