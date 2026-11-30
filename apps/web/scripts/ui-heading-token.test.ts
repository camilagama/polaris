import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * 17/24 at 600 is the `text-heading` token (`packages/ui/src/theme.css`), between `text-section` (15/20) and
 * `text-title` (24/32); money at 17 px is `text-value-md`. The size written by hand (`text-[1.0625rem]`, with or
 * without a line height after it, or `text-[17px]`) lets the line height and the tracking depend on whatever else the
 * element writes, and sits next to `text-section` in the same class list. The rule reads the `.ts` and `.tsx` of
 * `src/` (tests left out) and fails on that class in any element, `cn(...)` call or template string.
 *
 * What it does not see: a class built at run time, an arbitrary property (`[font-size:1.0625rem]`), a `style` prop,
 * and CSS, including the one written in a string of `src/server/` (`tips-stop-page.ts`); `src/styles/` alone may hold a size. A comment is skipped
 * only when it starts its line or follows whitespace or `{`, so a `//` or `/*` inside a string never hides code.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

/** Files that still write the size by hand: each one must still do it, and the list is empty today. */
const PENDENTES: readonly string[] = [];

const SOURCE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const LINE_COMMENT = /^[ \t]*\/\/[^\n]*/gm;
const BLOCK_COMMENT = /(?<=^|[\s{])\/\*[\s\S]*?\*\//g;
const HEADING_TOKEN = /(?<![\w-])text-heading(?![\w-])/;
const HAND_WRITTEN_17 = /text-\[(?:1\.0625rem|17px)\]/;

const blank = (part: string) => part.replace(/[^\n]/g, " ");

/** True when the source writes a 17 px text size by hand outside a comment. */
function writesHandWritten17(source: string): boolean {
  return HAND_WRITTEN_17.test(
    source.replace(LINE_COMMENT, blank).replace(BLOCK_COMMENT, blank)
  );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return SOURCE.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

/** The files that write the size by hand and are not in `PENDENTES`, each with the message that names the fix. */
function headingTokenProblems(
  entries: readonly { file: string; text: string }[],
  pendentes: readonly string[]
): string[] {
  const problems = entries
    .filter(
      (entry) =>
        !pendentes.includes(entry.file) && writesHandWritten17(entry.text)
    )
    .map(
      (entry) =>
        `${entry.file}: texto de 17 px escrito à mão; o título de 17/24 em 600 é \`text-heading\`, o dinheiro é \`text-value-md\` e o título de uma seção de 15 px é \`text-section\``
    );
  const stale = pendentes
    .filter(
      (file) =>
        !entries.some(
          (entry) => entry.file === file && writesHandWritten17(entry.text)
        )
    )
    .map(
      (file) =>
        `${file}: está em PENDENTES e não escreve mais o tamanho à mão; tire-o da lista`
    );
  return [...problems, ...stale];
}

describe("o texto de 17 px é o token text-heading, não um tamanho escrito à mão", () => {
  it("a árvore de src foi lida e os arquivos que usam o token estão nela", () => {
    const files = sources.map((entry) => entry.file);
    for (const file of [
      "src/sign-in/entry-ui.tsx",
      "src/legal/legal-page.tsx",
      "src/organization/closed-store-page.tsx",
    ]) {
      expect(files).toContain(file);
      const entry = sources.find((source) => source.file === file);
      expect(entry?.text).toMatch(HEADING_TOKEN);
    }
  });

  it("nenhum arquivo de produção de src escreve text-[1.0625rem] nem text-[17px]", () => {
    expect(PENDENTES).toEqual([]);
    expect(headingTokenProblems(sources, PENDENTES)).toEqual([]);
  });

  describe("controle plantado", () => {
    const planted = (file: string, text: string) => [{ file, text }];
    const FILE = "src/sign-in/entry-ui.tsx";

    it.each([
      '<p className="font-semibold text-[1.0625rem] tracking-tight">x</p>',
      '<h1 className={cn("text-[1.0625rem] text-section")}>x</h1>',
      'const TITLE = "scroll-mt-4 text-[1.0625rem]/6";',
      '<p className="min-[47.5rem]:text-[1.0625rem]">x</p>',
      '<p className="text-[17px]">x</p>',
      "const classes = `flex text-[1.0625rem]`;",
      'const a = "/*", b = "text-[1.0625rem]";',
    ])("reprova %s e nomeia o arquivo", (text) => {
      const problems = headingTokenProblems(planted(FILE, text), []);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(FILE);
      expect(problems[0]).toContain("text-heading");
    });

    it.each([
      '<p className="text-heading">x</p>',
      '<p className="text-value-md">x</p>',
      '<p className="text-[1.0625rem-x]">x</p>',
      '<p className="text-[1.125rem]">x</p>',
      '{/* <p className="text-[1.0625rem]">x</p> */}',
      '  // <p className="text-[1.0625rem]">x</p>',
    ])("não reprova %s", (text) => {
      expect(headingTokenProblems(planted(FILE, text), [])).toEqual([]);
    });

    it("um arquivo em PENDENTES passa enquanto ainda escreve o tamanho", () => {
      expect(
        headingTokenProblems(
          planted(FILE, '<p className="text-[17px]">x</p>'),
          [FILE]
        )
      ).toEqual([]);
    });

    it("um arquivo em PENDENTES que já não escreve o tamanho reprova, para sair da lista", () => {
      const problems = headingTokenProblems(
        planted(FILE, '<p className="text-heading">x</p>'),
        [FILE]
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain("PENDENTES");
    });
  });
});
