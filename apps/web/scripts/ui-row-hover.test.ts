import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md ("Foco, hover e movimento"): o hover de linha clicável, de tabela ou de lista que é link, tem uma medida só,
 * `bg-muted/60`, a que o contraste mede (`docs/design/contraste-v5.1.md`). A varredura lê todo `.tsx` de produção de `src/` e
 * reprova `hover:bg-muted/NN` com `NN` diferente de `60` e `hover:bg-muted` sem barra: o fundo cheio é a cor da linha marcada
 * (`data-[state=selected]:bg-muted`, que a varredura não lê), e no hover ele deixaria a linha sob o ponteiro igual à escolhida. O
 * `hover:bg-accent` do item de menu não é lido, nem o comentário de bloco ou de linha inteira (um `//` depois de código na mesma linha é lido: a forma não esconde a classe). Sem lista de pendentes: não há arquivo que fique com outra medida.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

const MEASURE = "60";
const ROW_HOVER =
  /(?<![\w-])hover:bg-muted(?:\/(?<opacity>\d+|\[[^\]]*\]))?(?![\w/[\]-])/g;

const COMMENT =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|^\s*\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT, (_match, quoted?: string) => quoted ?? "");

const TSX = /\.tsx$/;
const TEST_TSX = /\.test\.tsx$/;
const EXEMPT_DIRS: readonly { dir: string; why: string }[] = [
  { dir: "src/offline-poc/", why: "laboratório, fora das telas do app" },
  { dir: "src/server/", why: "Worker e e-mails, sem linha clicável" },
  { dir: "src/ui-gallery/", why: "galeria das peças" },
];
const isExempt = (file: string) =>
  EXEMPT_DIRS.some((entry) => file.startsWith(entry.dir));

const sourcesUnder = (dir: string): string[] =>
  readdirSync(join(web, dir), { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name, "en"))
    .flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        return sourcesUnder(path);
      }
      return TSX.test(entry.name) && !TEST_TSX.test(entry.name) ? [path] : [];
    });

const problems = (sources: ReadonlyMap<string, string>): string[] =>
  [...sources].flatMap(([file, source]) => {
    if (isExempt(file)) {
      return [];
    }
    return [...withoutComments(source).matchAll(ROW_HOVER)]
      .filter((match) => match.groups?.opacity !== MEASURE)
      .map(
        (match) =>
          `${file}: escreve ${match[0]}. O hover de linha clicável é hover:bg-muted/${MEASURE}, a medida do DESIGN.md e do contraste; o fundo cheio é a linha marcada.`
      );
  });

describe("o hover de linha clicável tem uma medida só", () => {
  it("nenhum .tsx de src/ escreve hover:bg-muted com outra opacidade que 60", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    expect(problems(sources)).toEqual([]);
  });

  it("a regex lê o código real: as peças e as telas do corte escrevem a medida de 60", () => {
    const reads = sourcesUnder("src").flatMap((file) =>
      [
        ...withoutComments(readFileSync(join(web, file), "utf8")).matchAll(
          ROW_HOVER
        ),
      ].map(() => file)
    );
    expect(reads.length).toBeGreaterThanOrEqual(5);
  });

  it("controle plantado: hover:bg-muted/50 num arquivo novo reprova e nomeia o arquivo", () => {
    expect(
      problems(
        new Map([
          [
            "src/novo/novo.tsx",
            `<a className="focus-ring hover:bg-muted/50" />`,
          ],
        ])
      )
    ).toEqual([
      "src/novo/novo.tsx: escreve hover:bg-muted/50. O hover de linha clicável é hover:bg-muted/60, a medida do DESIGN.md e do contraste; o fundo cheio é a linha marcada.",
    ]);
    expect(
      problems(
        new Map([
          ["src/novo/novo.tsx", `<a className="md:hover:bg-muted/[0.4]" />`],
        ])
      )
    ).toHaveLength(1);
  });

  it("controle plantado: hover:bg-muted sem barra, o fundo cheio da linha marcada, reprova e nomeia o arquivo", () => {
    expect(
      problems(
        new Map([["src/novo/novo.tsx", `<a className="hover:bg-muted" />`]])
      )
    ).toEqual([
      "src/novo/novo.tsx: escreve hover:bg-muted. O hover de linha clicável é hover:bg-muted/60, a medida do DESIGN.md e do contraste; o fundo cheio é a linha marcada.",
    ]);
    for (const text of [
      `<a className="md:hover:bg-muted focus-ring" />`,
      `<a className="hover:bg-muted!" />`,
      `<a className='hover:bg-muted' />`,
      "const c = `hover:bg-muted`;",
      `<a className="data-[state=selected]:bg-muted hover:bg-muted" />`,
    ]) {
      expect(problems(new Map([["src/novo/novo.tsx", text]]))).toHaveLength(1);
    }
  });

  it("controle plantado: a forma com ! e a classe depois de // no meio da linha ou numa crase reprovam", () => {
    for (const text of [
      `<a className="!hover:bg-muted/50" />`,
      `<a className="hover:bg-muted/50!" />`,
      `<b>a // b</b><a className="hover:bg-muted/50" />`,
      "const c = `a // x hover:bg-muted/50`;",
    ]) {
      expect(problems(new Map([["src/novo/novo.tsx", text]]))).toHaveLength(1);
    }
  });

  it("controle plantado: hover:bg-muted/60, data-[state=selected]:bg-muted, bg-muted-foreground, bg-accent e comentário não reprovam", () => {
    expect(
      problems(
        new Map([
          [
            "src/novo/novo.tsx",
            [
              `<a className="hover:bg-muted/60" />`,
              `<a className="hover:bg-muted/60!" />`,
              `<a className="data-[state=selected]:bg-muted" />`,
              `<a className="hover:bg-muted-foreground" />`,
              `<li className="hover:bg-accent" />`,
              `<li className="group-hover:bg-muted/50" />`,
              "  // hover:bg-muted/50",
              "/* hover:bg-muted/40 */",
            ].join("\n"),
          ],
        ])
      )
    ).toEqual([]);
  });

  it("controle plantado: cada diretório isento existe e não é lido", () => {
    for (const entry of EXEMPT_DIRS) {
      expect(statSync(join(web, entry.dir)).isDirectory()).toBe(true);
      expect(entry.why.trim()).not.toBe("");
      expect(
        problems(new Map([[`${entry.dir}x.tsx`, `"hover:bg-muted/50"`]]))
      ).toEqual([]);
    }
  });
});
