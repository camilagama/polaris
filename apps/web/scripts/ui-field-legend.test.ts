import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * A legenda de um grupo de campos é o `FieldLegend` de `ui/field.tsx` (`variant="label"` é `font-medium text-sm`), para
 * que uma mudança de peso, tamanho ou espaço pegue todas as telas. A varredura lê todo `.tsx` de produção de `src/`
 * (menos `ui/field.tsx`, que define o `FieldLegend`, e os testes) e reprova um `<legend` escrito à mão com `font-medium`
 * e `text-sm` na própria tag. A guarda é sintática: classe vinda de constante não se vê. A `legend className="sr-only"`
 * continua valendo: é só para leitor de tela.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

const FONT_MEDIUM = /(?<![\w-])font-medium(?![\w-])/;
const TEXT_SM = /(?<![\w-])text-sm(?![\w-])/;
const TSX = /\.tsx$/;
const TEST_TSX = /\.test\.tsx$/;

const EXCLUDED: readonly string[] = ["src/ui/field.tsx"];

const LEGEND_OPEN = /<legend(?=[\s/>])/;
const LEGEND_START = /<legend(?=[\s/>])/g;
const QUOTES = new Set(['"', "'", "`"]);

/** Index of the `>` that closes the tag opened before `from`: a `>` inside quotes or JSX braces (`has-[>svg]:pl-0`, `a > b`, `=>`) does not end it. */
function tagEnd(source: string, from: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let at = from; at < source.length; at += 1) {
    const ch = source[at] ?? "";
    if (quote !== null) {
      if (ch === "\\") {
        at += 1;
      } else if (ch === quote) {
        quote = null;
      }
    } else if (QUOTES.has(ch)) {
      quote = ch;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
    } else if (ch === ">" && depth <= 0) {
      return at;
    }
  }
  return source.length - 1;
}

function legendTags(source: string): string[] {
  return [...source.matchAll(LEGEND_START)].map((match) =>
    source.slice(match.index, tagEnd(source, match.index + match[0].length) + 1)
  );
}

function handwrittenLabelLegends(source: string): string[] {
  return legendTags(source).filter(
    (tag) => FONT_MEDIUM.test(tag) && TEXT_SM.test(tag)
  );
}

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

describe("a legenda de grupo é o FieldLegend", () => {
  it("nenhum <legend> escrito à mão repete font-medium text-sm", () => {
    const found = sourcesUnder("src")
      .filter((file) => !EXCLUDED.includes(file))
      .flatMap((file) =>
        handwrittenLabelLegends(readFileSync(join(web, file), "utf8")).map(
          (tag) => `${file}: ${tag}`
        )
      );
    expect(
      found,
      'Use <FieldLegend variant="label"> de @/ui/field (com className="mb-0" dentro de um gap) no lugar do <legend> à mão.'
    ).toEqual([]);
  });

  it("cada exclusão ainda tem um <legend> que a guarda reprovaria", () => {
    for (const file of EXCLUDED) {
      const source = readFileSync(join(web, file), "utf8");
      expect(LEGEND_OPEN.test(source), file).toBe(true);
      expect(handwrittenLabelLegends(source), file).not.toHaveLength(0);
    }
  });

  it("controle plantado: reprova a legenda à mão, em qualquer ordem e em várias linhas", () => {
    expect(
      handwrittenLabelLegends(
        '<legend className="font-medium text-sm">A</legend>'
      )
    ).toHaveLength(1);
    expect(
      handwrittenLabelLegends(
        '<legend className="px-1 text-sm font-medium">A</legend>'
      )
    ).toHaveLength(1);
    expect(
      handwrittenLabelLegends(
        '<legend\n  className={cn("mb-1", "font-medium text-sm")}\n>A</legend>'
      )
    ).toHaveLength(1);
  });

  it("controle plantado: um => no atributo não corta a tag antes das classes", () => {
    expect(
      handwrittenLabelLegends(
        '<legend onClick={() => go()} className="font-medium text-sm">A</legend>'
      )
    ).toHaveLength(1);
  });

  it("controle plantado: um > dentro de aspas ou de chaves não corta a tag antes das classes", () => {
    expect(
      handwrittenLabelLegends(
        '<legend className="has-[>svg]:pl-0 font-medium text-sm">A</legend>'
      )
    ).toHaveLength(1);
    expect(
      handwrittenLabelLegends(
        "<legend className='has-[>svg]:pl-0 font-medium text-sm'>A</legend>"
      )
    ).toHaveLength(1);
    expect(
      handwrittenLabelLegends(
        "<legend className={`has-[>svg]:pl-0 font-medium text-sm`}>A</legend>"
      )
    ).toHaveLength(1);
    expect(
      handwrittenLabelLegends(
        '<legend className={cn("has-[>svg]:pl-0", ok > 1 && "font-medium text-sm")}>A</legend>'
      )
    ).toHaveLength(1);
  });

  it("controle plantado: a mesma tag com has-[>svg] e sem as duas classes passa, e a tag lida vai até o fim", () => {
    expect(
      handwrittenLabelLegends(
        '<legend className="has-[>svg]:pl-0 sr-only">A</legend>'
      )
    ).toEqual([]);
    expect(
      legendTags('<legend className="has-[>svg]:pl-0 text-xs">A</legend>')
    ).toEqual(['<legend className="has-[>svg]:pl-0 text-xs">']);
    expect(
      legendTags(
        '<legend onClick={() => go(a > b)} title="x > y">A</legend><legend>B</legend>'
      )
    ).toEqual(['<legend onClick={() => go(a > b)} title="x > y">', "<legend>"]);
    expect(legendTags("<legendary>A</legendary>")).toEqual([]);
    expect(legendTags("<legend-x>A</legend-x>")).toEqual([]);
  });

  it("controle plantado: aspas escapadas, chaves aninhadas, crase fora de chaves e tag sem fechar", () => {
    expect(
      handwrittenLabelLegends(
        '<legend title="a\\" > b" className="font-medium text-sm">A</legend>'
      )
    ).toHaveLength(1);
    expect(
      handwrittenLabelLegends(
        '<legend className={cn({ a: 1 }, ok > 1 && "font-medium text-sm")}>A</legend>'
      )
    ).toHaveLength(1);
    expect(
      legendTags('<legend title=`a > b` className="font-medium text-sm">A')
    ).toEqual(['<legend title=`a > b` className="font-medium text-sm">']);
    expect(
      handwrittenLabelLegends('<legend className="font-medium text-sm"')
    ).toHaveLength(1);
  });

  it("controle plantado: a legenda só para leitor de tela e o FieldLegend passam", () => {
    expect(
      handwrittenLabelLegends('<legend className="sr-only">A</legend>')
    ).toEqual([]);
    expect(handwrittenLabelLegends("<legend>A</legend>")).toEqual([]);
    expect(
      handwrittenLabelLegends(
        '<FieldLegend className="mb-0" variant="label">A</FieldLegend>'
      )
    ).toEqual([]);
    expect(
      handwrittenLabelLegends(
        '<legend className="font-medium text-smaller">A</legend>'
      )
    ).toEqual([]);
  });
});
