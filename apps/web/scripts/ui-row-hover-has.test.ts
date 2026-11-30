import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md "hover de linha": o fundo de uma linha clicável sob o ponteiro é `bg-muted/60`. Uma linha cujo botão de
 * abrir acende a linha toda escreve o hover dentro de um `has-[…]` (`has-[…:hover]:bg-muted/NN`), forma que a regex de
 * `hover:bg-muted/NN` não alcança. A varredura lê todo `.tsx` de produção de `src/` e reprova o `:hover]:bg-muted/NN` com
 * `NN` diferente de 60 e o `:hover]:bg-muted` sem barra: o fundo cheio é a cor da linha marcada
 * (`data-[state=selected]:bg-muted`, que a varredura não lê), como na trava do `hover:bg-muted` de
 * `ui-row-hover.test.ts`. `PENDENTES` é a lista exata
 * dos arquivos que ainda escrevem o hover com outra medida; só encolhe.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const PENDENTES: readonly string[] = [];

const ROW_HOVER_OPACITY = "60";

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const OUT_OF_SCOPE = /^src\/(?:ui-gallery|offline-poc|server)\//;

const HAS_HOVER_BG =
  /:hover\]:bg-muted(?:\/(?<opacity>[\w.[\]]+))?(?![\w/[\]-])/g;

const COMMENT =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gm;

/** Block comments and whole-line comments become spaces; a `//` after code or inside a string is not a comment. */
const blankComments = (text: string) =>
  text.replace(
    COMMENT,
    (match, quoted?: string) => quoted ?? match.replace(/[^\n]/g, " ")
  );

export function wrongHasHovers(source: string): string[] {
  return [...blankComments(source).matchAll(HAS_HOVER_BG)]
    .filter((match) => match.groups?.opacity !== ROW_HOVER_OPACITY)
    .map((match) => match[0]);
}

interface Entry {
  file: string;
  text: string;
}

export function rowHoverHasProblems(
  pending: readonly string[],
  entries: readonly Entry[]
): string[] {
  const problems: string[] = [];
  const listed = new Set(pending);
  const seen = new Set<string>();
  for (const { file, text } of entries) {
    if (OUT_OF_SCOPE.test(file)) {
      continue;
    }
    const wrong = wrongHasHovers(text);
    if (wrong.length > 0) {
      seen.add(file);
      if (!listed.has(file)) {
        problems.push(
          `${file}: hover de linha dentro de has-[…] com opacidade fora de ${ROW_HOVER_OPACITY} ou sem opacidade (${[...new Set(wrong)].join(", ")}); use bg-muted/${ROW_HOVER_OPACITY}, o fundo cheio é a linha marcada`
        );
      }
    }
  }
  for (const file of pending) {
    if (!seen.has(file)) {
      problems.push(`${file}: está em PENDENTES e não escreve mais o hover`);
    }
  }
  if (
    !pending.every(
      (file, index) => index === 0 || (pending[index - 1] ?? "") < file
    )
  ) {
    problems.push("PENDENTES fora de ordem ou com repetição");
  }
  return problems;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return TSX.test(name) && !TEST_FILE.test(name) ? [path] : [];
  });
}

const sources: Entry[] = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

describe("hover de linha dentro de has-[…]", () => {
  it("nenhum .tsx de src/ escreve :hover]:bg-muted/NN com NN fora de 60", () => {
    expect(rowHoverHasProblems(PENDENTES, sources)).toEqual([]);
  });

  it("a varredura lê a linha de produto do Catálogo", () => {
    const files = new Set(sources.map((entry) => entry.file));
    expect(files.has("src/catalog/screen-parts.tsx")).toBe(true);
  });
});

describe("controle plantado do hover dentro de has-[…]", () => {
  const entry = (text: string, file = "src/a.tsx"): Entry[] => [{ file, text }];

  it("reprova a classe antiga de screen-parts e nomeia o arquivo", () => {
    const old = `export const OPENABLE_ROW_CLASS =
  "has-[[data-row-open]:not([aria-disabled]):hover]:bg-muted/50";`;
    const problems = rowHoverHasProblems(
      [],
      entry(old, "src/catalog/screen-parts.tsx")
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("src/catalog/screen-parts.tsx");
    expect(problems[0]).toContain(":hover]:bg-muted/50");
  });

  it.each([
    "has-[[data-row-open]:hover]:bg-muted/50",
    "has-[[data-row-open]:hover]:bg-muted/40",
    "has-[[data-row-open]:hover]:bg-muted/[.5]",
    "md:has-[[data-row-open]:hover]:bg-muted/70",
  ])("reprova %s", (cls) => {
    expect(
      rowHoverHasProblems([], entry(`<div className="${cls}" />`))
    ).toHaveLength(1);
  });

  it.each([
    "has-[[data-row-open]:hover]:bg-muted",
    "md:has-[[data-row-open]:hover]:bg-muted",
    "has-[[data-row-open]:not([aria-disabled]):hover]:bg-muted",
    "has-[[data-row-open]:hover]:bg-muted!",
  ])("reprova o fundo cheio, a cor da linha marcada: %s", (cls) => {
    const problems = rowHoverHasProblems(
      [],
      entry(`<div className="${cls}" />`)
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("src/a.tsx");
    expect(problems[0]).toContain(":hover]:bg-muted");
  });

  it("aceita a cor da linha marcada fora do hover e o bg-muted-foreground", () => {
    expect(
      rowHoverHasProblems(
        [],
        entry(
          `<div className="data-[state=selected]:bg-muted has-[[data-row-open]:hover]:text-muted-foreground has-[:hover]:bg-muted-foreground has-[:hover]:bg-muted/60!" />`
        )
      )
    ).toEqual([]);
  });

  it("aceita o hover em 60 e o hover de fora do has-[…]", () => {
    expect(
      rowHoverHasProblems(
        [],
        entry(
          `<div className="has-[[data-row-open]:not([aria-disabled]):hover]:bg-muted/60 hover:bg-muted/50" />`
        )
      )
    ).toEqual([]);
  });

  it("a classe depois de // no meio da linha ou numa crase reprova", () => {
    for (const text of [
      `<b>a // b</b><a className="has-[:hover]:bg-muted/50" />`,
      "const c = `a // x has-[:hover]:bg-muted/50`;",
      `const g = "src/**/*.tsx"; const c = "has-[:hover]:bg-muted/50";`,
    ]) {
      expect(rowHoverHasProblems([], entry(text))).toHaveLength(1);
    }
  });

  it("não lê o texto em comentário", () => {
    const text =
      "// has-[:hover]:bg-muted/50\n/* has-[:hover]:bg-muted/40 */\nconst a = 1;";
    expect(rowHoverHasProblems([], entry(text))).toEqual([]);
  });

  it("a lista aceita o arquivo pendente e reprova o que já foi limpo ou está fora de ordem", () => {
    const wrong = `<div className="has-[:hover]:bg-muted/50" />`;
    expect(rowHoverHasProblems(["src/a.tsx"], entry(wrong))).toEqual([]);
    expect(rowHoverHasProblems(["src/a.tsx"], entry("<div />"))).toHaveLength(
      1
    );
    expect(
      rowHoverHasProblems(
        ["src/b.tsx", "src/a.tsx"],
        [
          { file: "src/a.tsx", text: wrong },
          { file: "src/b.tsx", text: wrong },
        ]
      )
    ).toEqual(["PENDENTES fora de ordem ou com repetição"]);
  });
});
