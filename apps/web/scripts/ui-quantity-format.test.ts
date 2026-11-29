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
 * `ARQUIVOS_DE_CONTAGEM` is the closed list of the files whose sentences count things under names the common rule does not
 * know (`count`, `counts[i]`, `total`, `remaining`, `rest`, a count of characters, operations or variants): in them those names are
 * read as quantities too, with the same two lists as the way out.
 *
 * `PENDENTES` is the closed list of the files whose sentences are not migrated yet and `EXCECOES` the closed list of the
 * interpolations that read like a quantity but are not one, each with its reason. An entry that no longer has the fault
 * or whose file is gone fails too, so neither list outlives the work.
 */
const web = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(web, "src");

export const ARQUIVOS_DE_CONTAGEM: readonly string[] = [
  "src/catalog/product-delete-dialog.tsx",
  "src/catalog/product-variants-model.ts",
  "src/offline/runtime/offline-access-expired.tsx",
  "src/organization/closed-queue-model.ts",
];

export const PENDENTES: readonly { file: string; motivo: string }[] = [];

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
    expressao: "rest",
    file: "src/organization/closed-queue-model.ts",
    motivo:
      'rest é a frase inteira ("Restou 1 operação…" ou a que já passa remaining por formatQuantity), não um número',
  },
  {
    expressao: "requested",
    file: "src/organization/closed-store-model.ts",
    motivo: "requested é a data do pedido de encerramento, não uma quantidade",
  },
  {
    expressao: "row.available",
    file: "src/sales/sale-return-model.ts",
    motivo: "chave interna de posição, não é texto para o lojista",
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
const COUNT_NAME =
  /^(?:\w*Quantity|quantity|requested|available|units|balance|count|counts|total|remaining|rest)$/;

/** Comments become spaces (newlines stay), so a commented `${x.quantity}` is not read and the lines keep their numbers. */
const blankComments = (text: string) =>
  text.replace(/\/\*[\s\S]*?\*\/|(?:^|\s)\/\/[^\n]*/gm, (part) =>
    part.replace(/[^\n]/g, " ")
  );

const INDEX_PREFIX = /\??\.?$/;

/** `counts?.[idx[0]]` becomes `counts`: the balanced `[…]` groups at the end go, with the `?.` or `.` before them. */
function withoutIndexes(expression: string): string {
  let text = expression;
  while (text.endsWith("]")) {
    let depth = 0;
    let open = -1;
    for (const [back, char] of text.split("").reverse().entries()) {
      depth += char === "]" ? 1 : 0;
      depth -= char === "[" ? 1 : 0;
      if (depth === 0) {
        open = text.length - 1 - back;
        break;
      }
    }
    if (open < 0) {
      return text;
    }
    text = text.slice(0, open).replace(INDEX_PREFIX, "");
  }
  return text;
}

/**
 * The `${…}` expressions of a source that end in a quantity name, so not wrapped by a call such as `formatQuantity(…)`.
 * With `counting` the names of a count (`count`, `total`, `remaining`) are read too and a trailing index (`counts[i]`,
 * `counts?.[idx[0]]`) is looked through.
 */
export function bareQuantities(source: string, counting = false): string[] {
  const names = counting ? COUNT_NAME : QUANTITY_NAME;
  return [...blankComments(source).matchAll(INTERPOLATION)]
    .map((match) => (match[1] ?? "").trim())
    .filter((expression) =>
      names.test(
        LAST_NAME.exec(
          counting ? withoutIndexes(expression) : expression
        )?.[1] ?? ""
      )
    );
}

/** Whether a source writes a count in a sentence: an interpolation that is a bare count name or goes through `formatQuantity(`. */
export function hasCountSentence(source: string): boolean {
  return (
    bareQuantities(source, true).length > 0 ||
    [...blankComments(source).matchAll(INTERPOLATION)].some((match) =>
      (match[1] ?? "").includes("formatQuantity(")
    )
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

/** What is wrong between the closed lists (the third, ARQUIVOS_DE_CONTAGEM, only widens the names read in its files) and the files: bare quantities off the lists, entries without the fault or the file, order and repeats. */
export function listProblems(
  pendentes: readonly { file: string; motivo: string }[],
  excecoes: readonly { expressao: string; file: string; motivo: string }[],
  entries: readonly Entry[],
  contagem: readonly string[] = []
): string[] {
  const bare = new Map(
    entries.map(
      (entry) =>
        [
          entry.file,
          bareQuantities(entry.text, contagem.includes(entry.file)),
        ] as const
    )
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
    ...contagem
      .filter((file) => !bare.has(file))
      .map((file) => `${file}: entrada de ARQUIVOS_DE_CONTAGEM sem arquivo`),
    ...entries
      .filter((entry) => contagem.includes(entry.file))
      .filter((entry) => !hasCountSentence(entry.text))
      .map(
        (entry) =>
          `${entry.file}: entrada de ARQUIVOS_DE_CONTAGEM sem contagem em frase`
      ),
    ...(strictlyAscending(contagem)
      ? []
      : ["ARQUIVOS_DE_CONTAGEM fora de ordem ou com repetição"]),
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
    expect(
      listProblems(PENDENTES, EXCECOES, sources, ARQUIVOS_DE_CONTAGEM)
    ).toEqual([]);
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

  it("nos arquivos de contagem, count, counts[i], total e remaining também são quantidade", () => {
    expect(bareQuantities(fx("`«count» «a.total» «remaining»`"), true)).toEqual(
      ["count", "a.total", "remaining"]
    );
    expect(bareQuantities(fx("`tem «counts[only - 1]»`"), true)).toEqual([
      "counts[only - 1]",
    ]);
    expect(bareQuantities(fx("`e mais «rest»`"), true)).toEqual(["rest"]);
    expect(found("`e mais «rest»`")).toEqual([]);
    expect(
      bareQuantities(fx("`«counts[idx[0]]» «counts?.[i]»`"), true)
    ).toEqual(["counts[idx[0]]", "counts?.[i]"]);
    expect(
      bareQuantities(
        fx("`«formatQuantity(count)» «formatQuantity(counts[i] ?? 0)»`"),
        true
      )
    ).toEqual([]);
  });

  it("fora dos arquivos de contagem, count e total não são lidos", () => {
    expect(found("`«count» «total» «counts[i]»`")).toEqual([]);
  });

  it("reprova a contagem crua num arquivo de contagem e aceita a que passa por formatQuantity", () => {
    const file = "src/a.ts";
    expect(
      listProblems([], [], [{ file, text: fx("`são «count»`") }], [file])
    ).toHaveLength(1);
    expect(
      listProblems([], [], [{ file, text: fx("`são «count»`") }], [])
    ).toEqual([]);
    expect(
      listProblems(
        [],
        [],
        [{ file, text: fx("`são «formatQuantity(count)»`") }],
        [file]
      )
    ).toEqual([]);
  });

  it("reprova o arquivo listado em ARQUIVOS_DE_CONTAGEM que não tem mais contagem em frase", () => {
    const file = "src/a.ts";
    expect(
      listProblems([], [], [{ file, text: fx("`sem número aqui`") }], [file])
    ).toEqual([
      `${file}: entrada de ARQUIVOS_DE_CONTAGEM sem contagem em frase`,
    ]);
    expect(
      listProblems([], [], [{ file, text: fx("`são «x.name»`") }], [file])
    ).toHaveLength(1);
    expect(
      listProblems(
        [],
        [],
        [{ file, text: fx("`são «formatQuantity(count)»`") }],
        [file]
      )
    ).toEqual([]);
    expect(
      listProblems(
        [],
        [],
        [{ file, text: fx("// `são «formatQuantity(count)»`") }],
        [file]
      )
    ).toHaveLength(1);
  });

  it("reprova a lista de contagem com arquivo que não existe, fora de ordem ou repetido", () => {
    const text = fx("`«formatQuantity(count)»`");
    const entries = [
      { file: "src/a.ts", text },
      { file: "src/b.ts", text },
    ];
    expect(listProblems([], [], entries, ["src/gone.ts"])).toHaveLength(1);
    expect(
      listProblems([], [], entries, ["src/b.ts", "src/a.ts"])
    ).toHaveLength(1);
    expect(
      listProblems([], [], entries, ["src/a.ts", "src/a.ts"])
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
