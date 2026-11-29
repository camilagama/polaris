import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md: `text-title` is the screen title (24/32, 22/28 on touch). The class is written once, in `H1_CLASS`
 * (`ui/title-class.ts`), and a screen title is the `<ScreenTitle>` piece. A status line such as a result is
 * `font-medium` and a section heading is `text-section`. The rule reads the `.ts` and `.tsx` of `src/` (tests, the
 * gallery, the offline lab and `server/` excluded) and fails on the whole word `text-title` in any file other than
 * the one that defines it, in any element (`<p>`, `<span>`, a `cn(...)` call), where `ui-source-rules.test.ts` only
 * reads `<h1>`.
 *
 * `PENDING` is the closed list of files that still write the class outside the definition, each with the reason; it
 * only shrinks. An entry whose file no longer writes it, or is gone, fails too.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

const DEFINITION = "src/ui/title-class.ts";

interface Pending {
  file: string;
  reason: string;
}

export const PENDING: readonly Pending[] = [];

const SOURCE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const EXCLUDED_DIRS = ["ui-gallery", "offline-poc", "server"];
const COMMENT = /\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;
const TITLE_TOKEN = /(?<![\w-])text-title(?![\w-])/;

const blankComments = (text: string) =>
  text.replace(COMMENT, (part) => part.replace(/[^\n]/g, " "));

/** True when the source writes the class `text-title` outside a comment. */
export function writesTitleToken(source: string): boolean {
  return TITLE_TOKEN.test(blankComments(source));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return EXCLUDED_DIRS.includes(name) ? [] : sourceFiles(path);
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

/** What is wrong between the closed list and the files: files off the list that write the class, stale entries. */
export function titleTokenProblems(
  pending: readonly Pending[],
  entries: readonly { file: string; text: string }[]
): string[] {
  const listed = new Set(pending.map((entry) => entry.file));
  const writing = entries.filter(
    (entry) => entry.file !== DEFINITION && writesTitleToken(entry.text)
  );
  const writingFiles = new Set(writing.map((entry) => entry.file));
  return [
    ...writing
      .filter((entry) => !listed.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: \`text-title\` é o título de tela (\`H1_CLASS\`, 24/32): título de tela é <ScreenTitle>, a linha de um resultado é \`font-medium\` e o título de uma seção é \`text-section\``
      ),
    ...pending
      .filter((entry) => !writingFiles.has(entry.file))
      .map(
        (entry) =>
          `${entry.file}: entrada de PENDING (${entry.reason}) sem arquivo ou que já não escreve text-title; tire-a da lista`
      ),
    ...pending
      .filter((entry) => entry.reason.trim() === "")
      .map((entry) => `${entry.file}: entrada de PENDING sem motivo`),
  ];
}

describe("text-title só existe na definição do título de tela", () => {
  it("a árvore de src foi lida e a definição está nela", () => {
    expect(sources.length).toBeGreaterThan(300);
    const definition = sources.find((entry) => entry.file === DEFINITION);
    expect(definition).toBeDefined();
    expect(writesTitleToken(definition?.text ?? "")).toBe(true);
  });

  it("nenhum arquivo de produção de src escreve text-title fora de ui/title-class.ts", () => {
    expect(titleTokenProblems(PENDING, sources)).toEqual([]);
  });

  it("a lista PENDING está vazia", () => {
    expect(PENDING).toEqual([]);
  });

  describe("controle plantado", () => {
    const planted = (file: string, text: string) => [{ file, text }];

    it.each([
      '<p className="font-medium text-title">{texts.title}</p>',
      '<span className={cn("text-title", className)}>x</span>',
      '<p className="min-[47.5rem]:text-title">x</p>',
      "const classes = `flex text-title`;",
    ])("reprova %s e nomeia o arquivo", (text) => {
      const problems = titleTokenProblems(
        [],
        planted("src/catalog/product-import/import-result-step.tsx", text)
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(
        "src/catalog/product-import/import-result-step.tsx"
      );
      expect(problems[0]).toContain("<ScreenTitle>");
    });

    it.each([
      '<p className="font-medium">{texts.title}</p>',
      '<h2 className="text-section">x</h2>',
      '<p className="text-title-foreground">x</p>',
      '<p className="text-subtitle">x</p>',
      '{/* <p className="text-title">x</p> */}',
      '// <p className="text-title">x</p>',
    ])("não reprova %s", (text) => {
      expect(
        titleTokenProblems(
          [],
          planted("src/catalog/product-import/import-result-step.tsx", text)
        )
      ).toEqual([]);
    });

    it("a própria H1_CLASS em ui/title-class.ts passa", () => {
      expect(
        titleTokenProblems(
          [],
          planted(
            DEFINITION,
            'export const H1_CLASS = "min-w-0 text-title [overflow-wrap:anywhere] hyphens-auto";'
          )
        )
      ).toEqual([]);
    });

    it("uma entrada de PENDING sem uso, ou sem motivo, reprova", () => {
      const file = "src/catalog/product-import/import-result-step.tsx";
      expect(
        titleTokenProblems(
          [{ file, reason: "t0" }],
          planted(file, '<p className="font-medium">x</p>')
        )
      ).toEqual([expect.stringContaining("tire-a da lista")]);
      expect(
        titleTokenProblems(
          [{ file, reason: " " }],
          planted(file, '<p className="text-title">x</p>')
        )
      ).toEqual([expect.stringContaining("sem motivo")]);
    });
  });
});
