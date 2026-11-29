import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * DESIGN.md (the thousands dot of Nova venda): every quantity written inside a sentence goes through `formatQuantity`, so the same
 * balance reads "1.500" in Estoque, in Nova venda and in Pendências. The rule reads the `.ts` and `.tsx` of `src/`
 * (tests, the gallery, `server/` and `offline-poc/` excluded) and fails an interpolation `${…}` whose last name is a
 * quantity (`quantity`, `…Quantity`, `requested`, `available`, `units`, `balance`) and that is not wrapped by
 * `formatQuantity(`. It reads template literals only: a number written as JSX text (`{row.available}`) or under another name is out of its reach.
 *
 * `PENDENTES` is the closed list of the files whose sentences are not migrated yet and `EXCECOES` the closed list of the
 * interpolations that read like a quantity but are not one, each with its reason. An entry that no longer has the fault
 * or whose file is gone fails too, so neither list outlives the work.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const PENDENTES: readonly { file: string; motivo: string }[] = [
  {
    file: "src/sales/queue-offline-sale.ts",
    motivo: "corte 1 (Nova venda e Detalhe)",
  },
  {
    file: "src/sales/sale-form-model.ts",
    motivo: "corte 1 (Nova venda e Detalhe)",
  },
  {
    file: "src/sales/sale-history-model.ts",
    motivo: "corte 2 (Devolução e histórico de devoluções)",
  },
  {
    file: "src/sales/sale-return-model.ts",
    motivo: "corte 2 (Devolução e histórico de devoluções)",
  },
  {
    file: "src/sales/sale-return-table.tsx",
    motivo:
      "tabela da devolução: o rótulo do campo (até N) e as células Vendido, Já devolvido, Já voltou e Disponível ainda escrevem o número cru; fora dos cortes 1 e 2",
  },
];

export const EXCECOES: readonly {
  expressao: string;
  file: string;
  motivo: string;
}[] = [
  {
    expressao: "units",
    file: "src/dashboard/result-series.ts",
    motivo: 'units é a palavra "meses" ou "dias", não uma quantidade',
  },
  {
    expressao: "balance",
    file: "src/inventory/stock-command-model.ts",
    motivo:
      "balance já é o saldo passado por formatQuantity na primeira linha de balanceReadMessage",
  },
  {
    expressao: "requested",
    file: "src/organization/closed-store-model.ts",
    motivo: "requested é a data do pedido de encerramento, não uma quantidade",
  },
];

const SOURCE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const DECLARATION = /\.d\.ts$/;
const EXCLUDED_DIRS = new Set([
  "__golden__",
  "node_modules",
  "offline-poc",
  "server",
]);
const EXCLUDED_FILES = new Set(["src/ui/ui-gallery.tsx"]);
const INTERPOLATION = /\$\{([^{}]*)\}/g;
const LAST_NAME = /(?:^|[^\w$])([A-Za-z_$][\w$]*)$/;
const QUANTITY_NAME =
  /^(?:\w*Quantity|quantity|requested|available|units|balance)$/;

/** Comments become spaces (newlines stay), so a commented `${x.quantity}` is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

/** The `${…}` expressions of a source that end in a quantity name, so not wrapped by a call such as `formatQuantity(…)`. */
export function bareQuantities(source: string): string[] {
  return [...blankComments(source).matchAll(INTERPOLATION)]
    .map((match) => (match[1] ?? "").trim())
    .filter((expression) =>
      QUANTITY_NAME.test(LAST_NAME.exec(expression)?.[1] ?? "")
    );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        return EXCLUDED_DIRS.has(name) ? [] : sourceFiles(path);
      }
      const file = relative(web, path).replaceAll("\\", "/");
      return SOURCE.test(name) &&
        !TEST_FILE.test(name) &&
        !DECLARATION.test(name) &&
        !EXCLUDED_FILES.has(file)
        ? [path]
        : [];
    });
}

const sources = sourceFiles(SRC)
  .map((path) => ({
    file: relative(web, path).replaceAll("\\", "/"),
    text: readFileSync(path, "utf8"),
  }))
  .sort((a, b) => a.file.localeCompare(b.file));

interface Entry {
  file: string;
  text: string;
}

/** What is wrong between the two closed lists and the files: bare quantities off the lists, entries without the fault or the file, order and repeats. */
export function listProblems(
  pendentes: readonly { file: string; motivo: string }[],
  excecoes: readonly { expressao: string; file: string; motivo: string }[],
  entries: readonly Entry[]
): string[] {
  const bare = new Map(
    entries.map((entry) => [entry.file, bareQuantities(entry.text)] as const)
  );
  const pending = new Set(pendentes.map((item) => item.file));
  const excused = (file: string, expression: string) =>
    excecoes.some(
      (item) => item.file === file && item.expressao === expression
    );
  const files = pendentes.map((item) => item.file);
  const keys = excecoes.map((item) => `${item.file}\n${item.expressao}`);
  const strictlyAscending = (list: readonly string[]) =>
    list.every((item, index) => index === 0 || (list[index - 1] ?? "") < item);
  return [
    ...[...bare].flatMap(([file, expressions]) =>
      pending.has(file)
        ? []
        : expressions
            .filter((expression) => !excused(file, expression))
            .map(
              (expression) =>
                `${file}: \${${expression}} escreve a quantidade sem formatQuantity e não está em PENDENTES nem em EXCECOES`
            )
    ),
    ...pendentes
      .filter((item) => (bare.get(item.file) ?? []).length === 0)
      .map(
        (item) =>
          `${item.file}: entrada de PENDENTES sem arquivo ou sem quantidade fora da regra`
      ),
    ...pendentes
      .filter((item) => item.motivo.trim() === "")
      .map((item) => `${item.file}: entrada de PENDENTES sem motivo`),
    ...excecoes
      .filter((item) => !(bare.get(item.file) ?? []).includes(item.expressao))
      .map(
        (item) =>
          `${item.file}: entrada de EXCECOES \${${item.expressao}} sem arquivo ou sem essa expressão`
      ),
    ...excecoes
      .filter((item) => item.motivo.trim() === "")
      .map(
        (item) =>
          `${item.file}: entrada de EXCECOES \${${item.expressao}} sem motivo`
      ),
    ...(strictlyAscending(files)
      ? []
      : ["PENDENTES fora de ordem ou com repetição"]),
    ...(strictlyAscending(keys)
      ? []
      : ["EXCECOES fora de ordem ou com repetição"]),
  ];
}

describe("quantidade em frase com o ponto do milhar", () => {
  it("os arquivos de src/ passam a quantidade por formatQuantity e as duas listas são exatas", () => {
    expect(listProblems(PENDENTES, EXCECOES, sources)).toEqual([]);
  });

  it("lê arquivos de src/", () => {
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.map((entry) => entry.file)).toContain("src/lib/format.ts");
  });
});

const DOLLAR_BRACE = ["$", "{"].join("");

/** A fixture source written with « » where the template literal has `$\{ }`, so the linter does not read it as a stray placeholder. */
const fx = (text: string) =>
  text.replaceAll("«", DOLLAR_BRACE).replaceAll("»", "}");
const found = (text: string) => bareQuantities(fx(text));

describe("controle plantado da regra", () => {
  it("reprova a quantidade crua", () => {
    expect(found("`«x.quantity» unidades`")).toEqual(["x.quantity"]);
    expect(found("`«quantity» un.`")).toEqual(["quantity"]);
    expect(found("`«row.returnedQuantity» devolvidas`")).toEqual([
      "row.returnedQuantity",
    ]);
    expect(found("`pediu «s.requested», saldo «s.balance»`")).toEqual([
      "s.requested",
      "s.balance",
    ]);
    expect(found("`«a.available»`")).toEqual(["a.available"]);
    expect(found("`«units»`")).toEqual(["units"]);
  });

  it("aceita a quantidade que passa por formatQuantity", () => {
    expect(found("`«formatQuantity(x.quantity)» unidades`")).toEqual([]);
    expect(found("`«formatQuantity(quantity)»`")).toEqual([]);
  });

  it("lê a interpolação dentro de outra e não lê o que o plural escolhe", () => {
    expect(found('`«ok ? `«x.quantity» un.` : ""»`')).toEqual(["x.quantity"]);
    expect(
      found('`«formatQuantity(q)» «q === 1 ? "unidade" : "unidades"»`')
    ).toEqual([]);
  });

  it("não lê nome que só termina parecido nem comentário", () => {
    expect(found("`«x.quantityText»`")).toEqual([]);
    expect(found("`«x.unitsLabel»`")).toEqual([]);
    expect(found("// `«x.quantity»`")).toEqual([]);
    expect(found("/* `«x.quantity»` */")).toEqual([]);
  });

  it("reprova o arquivo com quantidade crua fora das listas", () => {
    expect(
      listProblems([], [], [{ file: "src/a.ts", text: fx("`«x.quantity»`") }])
    ).toHaveLength(1);
  });

  it("aceita o arquivo com quantidade crua que está em PENDENTES ou em EXCECOES", () => {
    const entry = { file: "src/a.ts", text: fx("`«x.quantity»`") };
    expect(
      listProblems([{ file: "src/a.ts", motivo: "corte 1" }], [], [entry])
    ).toEqual([]);
    expect(
      listProblems(
        [],
        [{ expressao: "x.quantity", file: "src/a.ts", motivo: "texto" }],
        [entry]
      )
    ).toEqual([]);
  });

  it("uma exceção não cobre outra expressão do mesmo arquivo", () => {
    expect(
      listProblems(
        [],
        [{ expressao: "x.quantity", file: "src/a.ts", motivo: "texto" }],
        [{ file: "src/a.ts", text: fx("`«x.quantity» «y.requested»`") }]
      )
    ).toHaveLength(1);
  });

  it("reprova a entrada de PENDENTES de um arquivo que já migrou", () => {
    expect(
      listProblems(
        [{ file: "src/a.ts", motivo: "corte 1" }],
        [],
        [{ file: "src/a.ts", text: fx("`«formatQuantity(x.quantity)»`") }]
      )
    ).toHaveLength(1);
  });

  it("reprova a entrada de PENDENTES ou de EXCECOES de um arquivo que não existe mais", () => {
    expect(
      listProblems([{ file: "src/gone.ts", motivo: "corte 1" }], [], [])
    ).toHaveLength(1);
    expect(
      listProblems(
        [],
        [{ expressao: "x.quantity", file: "src/gone.ts", motivo: "texto" }],
        []
      )
    ).toHaveLength(1);
  });

  it("reprova a exceção cuja expressão já não está no arquivo", () => {
    expect(
      listProblems(
        [],
        [{ expressao: "x.quantity", file: "src/a.ts", motivo: "texto" }],
        [{ file: "src/a.ts", text: fx("`«formatQuantity(x.quantity)»`") }]
      )
    ).toHaveLength(1);
  });

  it("reprova a entrada sem motivo", () => {
    const entry = { file: "src/a.ts", text: fx("`«x.quantity»`") };
    expect(
      listProblems([{ file: "src/a.ts", motivo: " " }], [], [entry])
    ).toHaveLength(1);
    expect(
      listProblems(
        [],
        [{ expressao: "x.quantity", file: "src/a.ts", motivo: "" }],
        [entry]
      )
    ).toHaveLength(1);
  });

  it("reprova as listas fora de ordem ou com repetição", () => {
    const entries = [
      { file: "src/a.ts", text: fx("`«x.quantity»`") },
      { file: "src/b.ts", text: fx("`«x.quantity»`") },
    ];
    const pending = (file: string) => ({ file, motivo: "corte 1" });
    expect(
      listProblems([pending("src/b.ts"), pending("src/a.ts")], [], entries)
    ).toHaveLength(1);
    expect(
      listProblems(
        [pending("src/a.ts"), pending("src/a.ts"), pending("src/b.ts")],
        [],
        entries
      )
    ).toHaveLength(1);
    const excuse = (file: string) => ({
      expressao: "x.quantity",
      file,
      motivo: "texto",
    });
    expect(
      listProblems([], [excuse("src/b.ts"), excuse("src/a.ts")], entries)
    ).toHaveLength(1);
  });

  it("aceita as listas exatas", () => {
    expect(
      listProblems(
        [{ file: "src/a.ts", motivo: "corte 1" }],
        [{ expressao: "x.quantity", file: "src/b.ts", motivo: "texto" }],
        [
          { file: "src/a.ts", text: fx("`«x.quantity»`") },
          { file: "src/b.ts", text: fx("`«x.quantity»`") },
        ]
      )
    ).toEqual([]);
  });

  it("não lê os arquivos de teste", () => {
    expect(TEST_FILE.test("a.test.ts")).toBe(true);
    expect(TEST_FILE.test("a.test.tsx")).toBe(true);
    expect(TEST_FILE.test("a.ts")).toBe(false);
  });
});
