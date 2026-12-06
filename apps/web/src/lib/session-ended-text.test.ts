import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SESSION_ENDED_HINT, SESSION_ENDED_TITLE } from "./session-ended-text";

const SOURCE_FILE = /\.(ts|tsx)$/;
const TEST_FILE = /\.test\.(ts|tsx)$/;
const STRING_OR_COMMENT =
  /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const TITLE_TEXT = SESSION_ENDED_TITLE.toLowerCase();
const OLD_TEXT = "sessão não está ativa";
const SOURCE_ROOT = fileURLToPath(new URL("..", import.meta.url));
const THIS_FILE = fileURLToPath(import.meta.url);
const TEXT_MODULE = fileURLToPath(
  new URL("session-ended-text.ts", import.meta.url)
);

function withoutComments(source: string): string {
  return source.replace(STRING_OR_COMMENT, (_all, text?: string) => text ?? "");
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
});
