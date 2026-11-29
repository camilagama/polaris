import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { jsxTagEnd } from "./jsx-tag-end";

/**
 * DESIGN.md (campo de valor em reais): o exemplo de um campo de dinheiro começa com "Ex.:". "0,00" lê como o valor
 * que o campo já tem. A varredura lê todo `.tsx` de produção de `src/` e reprova `placeholder="0,00"` (ou `"0.00"`) na
 * tag de um campo com `addon="R$"` e `inputMode="decimal"`, fora da lista exata `ALLOWED`: cada arquivo traz a conta
 * de usos e o motivo. Entrada que já não acha o padrão no arquivo (ou com outra conta) reprova, então a lista só encolhe.
 */
const web = fileURLToPath(new URL("..", import.meta.url));

interface Allowed {
  readonly file: string;
  readonly uses: number;
  readonly why: string;
}

const ALLOWED: readonly Allowed[] = [
  {
    file: "src/sales/sale-payment-section.tsx",
    uses: 1,
    why: "segundo passo do corte, fora da tarefa que trocou Despesas: o exemplo passa a 'Ex.: ...' e a entrada sai da lista",
  },
];

const TAG_START = /<[A-Z][\w.]*(?=[\s/>])/g;
const MONEY_ADDON = /\baddon=(?:"R\$"|'R\$'|\{\s*["'`]R\$["'`]\s*\})/;
const DECIMAL_MODE =
  /\binputMode=(?:"decimal"|'decimal'|\{\s*["'`]decimal["'`]\s*\})/;
const ZERO_EXAMPLE =
  /\bplaceholder=(?:"0[,.]00"|'0[,.]00'|\{\s*["'`]0[,.]00["'`]\s*\})/;

const COMMENT_OR_STRING =
  /("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm;

const withoutComments = (text: string) =>
  text.replace(COMMENT_OR_STRING, (_match, quoted?: string) => quoted ?? "");

function zeroExamples(rawSource: string): number {
  const source = withoutComments(rawSource);
  return [...source.matchAll(TAG_START)].filter((match) => {
    const tag = source.slice(
      match.index,
      jsxTagEnd(source, match.index + match[0].length) + 1
    );
    return (
      MONEY_ADDON.test(tag) && DECIMAL_MODE.test(tag) && ZERO_EXAMPLE.test(tag)
    );
  }).length;
}

const TSX = /\.tsx$/;
const TEST_TSX = /\.test\.tsx$/;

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

const isSorted = (names: readonly string[]) =>
  names.every(
    (name, index) =>
      index === 0 || (names[index - 1] ?? "").localeCompare(name, "en") < 0
  );

function problems(
  sources: ReadonlyMap<string, string>,
  allowed: readonly Allowed[]
): string[] {
  const out: string[] = [];
  if (!isSorted(allowed.map((entry) => entry.file))) {
    out.push("ALLOWED não está em ordem alfabética, sem repetir arquivo.");
  }
  const exact = new Map(allowed.map((entry) => [entry.file, entry]));
  for (const entry of allowed) {
    if (entry.why.trim() === "") {
      out.push(`${entry.file}: a exceção precisa de um motivo (why).`);
    }
  }
  for (const [file, source] of sources) {
    const found = zeroExamples(source);
    const entry = exact.get(file);
    if (found === 0 && entry === undefined) {
      continue;
    }
    if (entry === undefined) {
      out.push(
        `${file}: ${found} campo de valor em reais com placeholder "0,00". O exemplo começa com "Ex.:" (por exemplo "Ex.: 49,90"): "0,00" lê como o valor já digitado (DESIGN.md, campo de valor em reais).`
      );
    } else if (found !== entry.uses) {
      out.push(
        `${file}: ${found} campo de valor com placeholder "0,00", esperado ${entry.uses}. Tire a entrada de ALLOWED se o arquivo já não usa "0,00", ou acerte a conta.`
      );
    }
  }
  for (const entry of allowed) {
    if (!sources.has(entry.file)) {
      out.push(`${entry.file}: está em ALLOWED mas o arquivo não existe.`);
    }
  }
  return out;
}

const field = (attrs: string) => `<TextField ${attrs} />`;

describe("o exemplo do campo de valor em reais começa com Ex.:", () => {
  it("nenhum campo R$ de src/ escreve 0,00 como exemplo, fora da lista exata", () => {
    const files = sourcesUnder("src");
    const sources = new Map(
      files.map((file) => [file, readFileSync(join(web, file), "utf8")])
    );
    expect(files.length).toBeGreaterThan(100);
    expect(problems(sources, ALLOWED)).toEqual([]);
  });

  it("lê a tag inteira: o > de uma seta ou de um texto não a fecha, e só campo R$ decimal conta", () => {
    expect(
      zeroExamples(
        field(
          `addon="R$" onChange={(v) => set(a > b)} title="a > b" inputMode="decimal" placeholder="0,00"`
        )
      )
    ).toBe(1);
    expect(
      zeroExamples(field(`addon="R$" inputMode="decimal" placeholder="0.00"`))
    ).toBe(1);
    expect(
      zeroExamples(
        field(`addon="R$" inputMode="decimal" placeholder="Ex.: 150,00"`)
      )
    ).toBe(0);
    expect(zeroExamples(field(`inputMode="decimal" placeholder="0,00"`))).toBe(
      0
    );
    expect(zeroExamples(field(`addon="R$" placeholder="0,00"`))).toBe(0);
    expect(
      zeroExamples(field(`addon="%" inputMode="decimal" placeholder="0,00"`))
    ).toBe(0);
  });

  it("pega o exemplo e o modo escritos entre chaves", () => {
    expect(
      zeroExamples(
        field(`addon="R$" inputMode={"decimal"} placeholder={"0,00"}`)
      )
    ).toBe(1);
    expect(
      zeroExamples(
        field("addon={'R$'} inputMode=\"decimal\" placeholder={`0.00`}")
      )
    ).toBe(1);
  });

  it("controle plantado: o campo R$ com placeholder 0,00 fora da lista reprova", () => {
    const sources = new Map([
      [
        "src/novo/novo.tsx",
        field(`addon="R$" inputMode="decimal" placeholder="0,00"`),
      ],
    ]);
    expect(problems(sources, [])).toEqual([
      'src/novo/novo.tsx: 1 campo de valor em reais com placeholder "0,00". O exemplo começa com "Ex.:" (por exemplo "Ex.: 49,90"): "0,00" lê como o valor já digitado (DESIGN.md, campo de valor em reais).',
    ]);
  });

  it("controle plantado: dentro da lista passa, e um uso a mais reprova", () => {
    const allowed: Allowed[] = [{ file: "src/a/a.tsx", uses: 1, why: "teste" }];
    const one = field(`addon="R$" inputMode="decimal" placeholder="0,00"`);
    expect(problems(new Map([["src/a/a.tsx", one]]), allowed)).toEqual([]);
    expect(
      problems(new Map([["src/a/a.tsx", `${one}${one}`]]), allowed)
    ).toEqual([
      'src/a/a.tsx: 2 campo de valor com placeholder "0,00", esperado 1. Tire a entrada de ALLOWED se o arquivo já não usa "0,00", ou acerte a conta.',
    ]);
  });

  it("controle plantado: a lista não aceita arquivo que já não tem o 0,00, nem arquivo que sumiu", () => {
    const allowed: Allowed[] = [{ file: "src/a/a.tsx", uses: 1, why: "teste" }];
    const fixed = field(
      `addon="R$" inputMode="decimal" placeholder="Ex.: 9,90"`
    );
    expect(problems(new Map([["src/a/a.tsx", fixed]]), allowed)).toEqual([
      'src/a/a.tsx: 0 campo de valor com placeholder "0,00", esperado 1. Tire a entrada de ALLOWED se o arquivo já não usa "0,00", ou acerte a conta.',
    ]);
    expect(problems(new Map(), allowed)).toEqual([
      "src/a/a.tsx: está em ALLOWED mas o arquivo não existe.",
    ]);
  });

  it("controle plantado: 0,00 em comentário não conta; lista fora de ordem ou sem motivo reprova", () => {
    expect(
      zeroExamples(`// ${field(`addon="R$" inputMode="decimal" placeholder="0,00"`)}
        ${field(`addon="R$" inputMode="decimal" placeholder="Ex.: 1,00"`)}`)
    ).toBe(0);
    const unsorted: Allowed[] = [
      { file: "src/b/b.tsx", uses: 1, why: "x" },
      { file: "src/a/a.tsx", uses: 1, why: " " },
    ];
    const one = field(`addon="R$" inputMode="decimal" placeholder="0,00"`);
    expect(
      problems(
        new Map([
          ["src/a/a.tsx", one],
          ["src/b/b.tsx", one],
        ]),
        unsorted
      )
    ).toEqual([
      "ALLOWED não está em ordem alfabética, sem repetir arquivo.",
      "src/a/a.tsx: a exceção precisa de um motivo (why).",
    ]);
  });
});
