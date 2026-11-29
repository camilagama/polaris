import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md: `text-title` is the screen title (24/32, 22/28 on touch). The class is written once, in `H1_CLASS`
 * (`ui/title-class.ts`), and a screen title is the `<ScreenTitle>` piece. A status line such as a result is
 * `font-medium` and a section heading is `text-section`. The rule reads the `.ts` and `.tsx` of `src/` (tests and the
 * excluded folders below left out) and fails on the whole word `text-title` in any file other than the one that
 * defines it, in any element (`<p>`, `<span>`, a `cn(...)` call), where `ui-source-rules.test.ts` only reads `<h1>`.
 *
 * What it does not see: a class built at run time (`text-${name}`), the token read through `var(--text-title)` and
 * CSS (`@apply`), which `src/styles/` alone may hold. A comment is skipped only when it starts its line or follows
 * whitespace or `{`, so a `//` or `/*` inside a string never hides code.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const DEFINITION = "src/ui/title-class.ts";
const EXCLUDED_DIRS = ["src/ui-gallery", "src/offline-poc", "src/server"];

const SOURCE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const LINE_COMMENT = /^[ \t]*\/\/[^\n]*/gm;
const BLOCK_COMMENT = /(?<=^|[\s{])\/\*[\s\S]*?\*\//g;
const TITLE_TOKEN = /(?<![\w-])text-title(?![\w-])/;

const blank = (part: string) => part.replace(/[^\n]/g, " ");

/** True when the source writes the class `text-title` outside a comment. */
function writesTitleToken(source: string): boolean {
  return TITLE_TOKEN.test(
    source.replace(LINE_COMMENT, blank).replace(BLOCK_COMMENT, blank)
  );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    const rel = relative(web, path).replaceAll("\\", "/");
    if (statSync(path).isDirectory()) {
      return EXCLUDED_DIRS.includes(rel) ? [] : sourceFiles(path);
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

/** The files that write the class outside its definition, each with the message that names the fix. */
function titleTokenProblems(
  entries: readonly { file: string; text: string }[]
): string[] {
  return entries
    .filter(
      (entry) => entry.file !== DEFINITION && writesTitleToken(entry.text)
    )
    .map(
      (entry) =>
        `${entry.file}: \`text-title\` é o título de tela (\`H1_CLASS\`, 24/32): título de tela é <ScreenTitle>, a linha de um resultado é \`font-medium\` e o título de uma seção é \`text-section\``
    );
}

describe("text-title só existe na definição do título de tela", () => {
  it("a árvore de src foi lida, a definição está nela e as pastas excluídas existem", () => {
    const definition = sources.find((entry) => entry.file === DEFINITION);
    expect(definition).toBeDefined();
    expect(writesTitleToken(definition?.text ?? "")).toBe(true);
    expect(sources.map((entry) => entry.file)).toContain(
      "src/catalog/product-import/import-result-step.tsx"
    );
    for (const dir of EXCLUDED_DIRS) {
      expect(existsSync(join(web, dir)), dir).toBe(true);
      expect(sources.some((entry) => entry.file.startsWith(`${dir}/`))).toBe(
        false
      );
    }
  });

  it("nenhum arquivo de produção de src escreve text-title fora de ui/title-class.ts", () => {
    expect(titleTokenProblems(sources)).toEqual([]);
  });

  describe("controle plantado", () => {
    const planted = (file: string, text: string) => [{ file, text }];
    const FILE = "src/catalog/product-import/import-result-step.tsx";

    it.each([
      '<p className="font-medium text-title">{texts.title}</p>',
      '<span className={cn("text-title", className)}>x</span>',
      '<p className="min-[47.5rem]:text-title">x</p>',
      "const classes = `flex text-title`;",
      'const a = "https://x", b = "text-title";',
      'const a = "/*", b = "text-title";',
    ])("reprova %s e nomeia o arquivo", (text) => {
      const problems = titleTokenProblems(planted(FILE, text));
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(FILE);
      expect(problems[0]).toContain("<ScreenTitle>");
    });

    it.each([
      '<p className="font-medium">{texts.title}</p>',
      '<h2 className="text-section">x</h2>',
      '<p className="text-title-foreground">x</p>',
      '<p className="text-subtitle">x</p>',
      '{/* <p className="text-title">x</p> */}',
      '  // <p className="text-title">x</p>',
    ])("não reprova %s", (text) => {
      expect(titleTokenProblems(planted(FILE, text))).toEqual([]);
    });

    it("a própria H1_CLASS em ui/title-class.ts passa", () => {
      expect(
        titleTokenProblems(
          planted(
            DEFINITION,
            'export const H1_CLASS = "min-w-0 text-title [overflow-wrap:anywhere] hyphens-auto";'
          )
        )
      ).toEqual([]);
    });
  });
});
