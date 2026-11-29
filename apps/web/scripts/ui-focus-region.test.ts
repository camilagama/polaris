import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md "foco": a região que recebe o foco depois de uma ação (`tabIndex={-1}`) usa a utilidade `focus-ring`, o
 * contorno de 3 px em `--ring` (18:1 sobre o cartão). O halo de 3 px a 30% é a regra do campo e mora em `ui/`; numa
 * região fora das peças ele não tem a borda `--ring` que o completa e fica perto de 2:1, abaixo dos 3:1 da WCAG 1.4.11.
 * A varredura lê todo `.tsx` de produção de `src/` fora de `ui/` e reprova o anel de foco escrito à mão (qualquer cor, opacidade ou largura;
 * `ring-offset-*` não conta). `PENDENTES` é a lista exata dos arquivos que ainda o escrevem; só encolhe.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const PENDENTES: readonly string[] = [];

const TSX = /\.tsx$/;
const TEST_FILE = /\.test\.tsx$/;
const OUT_OF_SCOPE = /^src\/(?:ui|ui-gallery|offline-poc|server)\//;

const FOCUS_HALO =
  /(?<![\w:-])(?:[\w[\]-]+:)*(?:focus|focus-visible|focus-within):ring(?:-(?!offset)[\w./[\]-]+)?(?![\w/[\]-])/g;

/** Comments become spaces (newlines stay), so a commented class is not read. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

export function handWrittenHalos(source: string): string[] {
  return [...blankComments(source).matchAll(FOCUS_HALO)].map(
    (match) => match[0]
  );
}

interface Entry {
  file: string;
  text: string;
}

export function focusRegionProblems(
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
    const halos = handWrittenHalos(text);
    if (halos.length > 0) {
      seen.add(file);
      if (!listed.has(file)) {
        problems.push(
          `${file}: anel de foco à mão (${[...new Set(halos)].join(", ")}); use a utilidade \`focus-ring\` e tire o \`outline-none\``
        );
      }
    }
  }
  for (const file of pending) {
    if (!seen.has(file)) {
      problems.push(`${file}: está em PENDENTES e não escreve mais o anel`);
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

describe("anel de foco da região (focus-ring)", () => {
  it("fora de ui/ nenhum .tsx escreve o anel com opacidade ou ring-[3px]", () => {
    expect(focusRegionProblems(PENDENTES, sources)).toEqual([]);
  });

  it("a varredura lê a Nova venda e a peça com o anel", () => {
    const files = new Set(sources.map((entry) => entry.file));
    expect(files.has("src/sales/sale-summary-panel.tsx")).toBe(true);
    expect(files.has("src/ui/result-notice.tsx")).toBe(true);
  });
});

describe("controle plantado do anel de foco", () => {
  const entry = (text: string, file = "src/a.tsx"): Entry[] => [{ file, text }];

  it("reprova a classe antiga de sale-summary-panel e nomeia o arquivo", () => {
    const old = `<div className="grid rounded-lg outline-none empty:hidden focus-visible:ring-[3px] focus-visible:ring-ring/30" tabIndex={-1} />`;
    const problems = focusRegionProblems(
      [],
      entry(old, "src/sales/sale-summary-panel.tsx")
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("src/sales/sale-summary-panel.tsx");
  });

  it.each([
    "focus-visible:ring-ring/30",
    "focus:ring-ring/50",
    "focus-visible:ring-[3px]",
    "md:focus-visible:ring-ring/40",
    "focus-within:ring-3",
    "focus-visible:ring-primary/30",
    "focus-visible:ring-2",
    "focus-visible:ring-ring/[.3]",
  ])("reprova %s", (cls) => {
    expect(
      focusRegionProblems([], entry(`<div className="${cls}" />`))
    ).toHaveLength(1);
  });

  it("aceita o focus-ring e o recuo do anel", () => {
    expect(
      focusRegionProblems(
        [],
        entry(
          `<div className="focus-ring grid rounded-lg empty:hidden focus-visible:ring-offset-2" />`
        )
      )
    ).toEqual([]);
  });

  it("não lê o texto em comentário", () => {
    const text =
      "// focus-visible:ring-ring/30\n/* focus-visible:ring-[3px] */\nconst a = 1;";
    expect(focusRegionProblems([], entry(text))).toEqual([]);
  });

  it("não reprova o campo dentro de src/ui/", () => {
    expect(
      focusRegionProblems(
        [],
        entry(
          `<input className="focus-visible:ring-[3px] focus-visible:ring-ring/30" />`,
          "src/ui/input.tsx"
        )
      )
    ).toEqual([]);
  });

  it("a lista aceita o arquivo pendente e reprova o que já foi limpo ou está fora de ordem", () => {
    const halo = `<div className="focus-visible:ring-[3px]" />`;
    expect(focusRegionProblems(["src/a.tsx"], entry(halo))).toEqual([]);
    expect(focusRegionProblems(["src/a.tsx"], entry("<div />"))).toHaveLength(
      1
    );
    expect(
      focusRegionProblems(
        ["src/b.tsx", "src/a.tsx"],
        [
          { file: "src/a.tsx", text: halo },
          { file: "src/b.tsx", text: halo },
        ]
      )
    ).toEqual(["PENDENTES fora de ordem ou com repetição"]);
  });
});
