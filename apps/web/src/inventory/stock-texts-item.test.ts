import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { blankComments } from "../../scripts/jsx-tag-end";
import { attentionLines } from "../home/home-model";
import {
  mapStockError,
  type StockAction,
  startStockCommand,
  stockActionBlock,
  stockFieldRefusal,
} from "./stock-command-model";
import {
  defaultStockFilters,
  initialStockListState,
  STOCK_NO_VARIANTS_TITLE,
  type StockFilters,
  stockAttentionLinks,
  stockCountText,
  stockEmptyMessage,
  stockLoaded,
  stockMoreFailed,
} from "./stock-list-model";
import type { StockTarget } from "./stock-target";

/**
 * No Estoque e no "Precisa de ação" do Início o que se conta é "item". "Variante" só aparece onde a pessoa escolhe
 * ou configura uma: os textos dos modelos são conferidos um a um, e o código das duas pastas é varrido atrás da
 * palavra em qualquer outro lugar (texto de elemento, atributo, `aria-label`, string e template).
 */

const SOURCE_ROOT = fileURLToPath(new URL("..", import.meta.url));
const FOLDERS = ["home", "inventory"];
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
/** A palavra inteira: `variantId` e `variantEntryHref`, nomes no código, não contam. */
const THE_WORD = /(?:(?<!\p{L})|(?<=\\[nt]))variantes?(?!\p{L})/giu;

interface SourceFile {
  path: string;
  text: string;
}

/** Uma entrada por ocorrência: uma segunda na mesma linha de uma exceção também reprova. */
function mentions(files: readonly SourceFile[]): string[] {
  return files
    .flatMap(({ path, text }) =>
      blankComments(text)
        .split("\n")
        .flatMap((line) =>
          Array.from(line.matchAll(THE_WORD), () => `${path}: ${line.trim()}`)
        )
    )
    .sort();
}

function sourceFiles(directory: string): SourceFile[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourceFiles(path);
    }
    if (!SOURCE_FILE.test(entry.name) || TEST_FILE.test(entry.name)) {
      return [];
    }
    return [
      {
        path: relative(SOURCE_ROOT, path).replaceAll("\\", "/"),
        text: readFileSync(path, "utf8"),
      },
    ];
  });
}

/** O rótulo da confirmação quando o produto tem opções e a dica da busca, que nomeia o que se pode digitar. */
const EXCEPTIONS = [
  'inventory/inventory-page.tsx: placeholder="Produto, variante ou SKU"',
  'inventory/stock-command-model.ts: label: target.variantText === null ? "Produto" : "Variante",',
];

describe("a palavra no código do Estoque e do Início", () => {
  const files = FOLDERS.flatMap((folder) =>
    sourceFiles(join(SOURCE_ROOT, folder))
  );

  it("só aparece nas exceções", () => {
    expect(files.length).toBeGreaterThan(20);
    expect(mentions(files)).toEqual(EXCEPTIONS);
  });

  it.each([
    ["texto de elemento", "<p>Nenhuma variante cadastrada.</p>"],
    ["atributo", '<ul aria-label="Variantes em estoque" />'],
    ["string", 'const title = "1 variante sem custo";'],
    ["template", "const title = `há variantes`;"],
    ["maiúsculas", 'const title = "VARIANTE";'],
    ["depois de um escape", 'const title = "Estoque\\nvariante";'],
  ])("reprova em %s", (_name, text) => {
    expect(mentions([{ path: "inventory/plantado.tsx", text }])).toEqual([
      `inventory/plantado.tsx: ${text}`,
    ]);
  });

  it("reprova uma segunda ocorrência na linha de uma exceção", () => {
    const text =
      '<input placeholder="Produto, variante ou SKU" title="variante" />';
    expect(mentions([{ path: "inventory/plantado.tsx", text }])).toHaveLength(
      2
    );
  });

  it("não conta comentário nem nome no código", () => {
    const text = [
      "// 12 variantes",
      "/** Uma variante. */",
      "const href = variantEntryHref(row.variantId);",
    ].join("\n");
    expect(mentions([{ path: "inventory/plantado.ts", text }])).toEqual([]);
  });
});

const page = (count: number, more = false) => ({ count, more });

function attention(count: number, more = false) {
  return attentionLines({
    lowStock: page(count, more),
    refused: 0,
    soldWithoutCost: 1,
    unknownCost: page(count, more),
    withoutStock: page(count, more),
  }).map((line) => line.text);
}

describe("o número e o substantivo concordam", () => {
  it('"Precisa de ação" do Início', () => {
    expect(attention(1)).toEqual([
      "1 item sem custo",
      "1 item sem saldo",
      "1 item com saldo baixo",
    ]);
    expect(attention(12)).toEqual([
      "12 itens sem custo",
      "12 itens sem saldo",
      "12 itens com saldo baixo",
    ]);
    expect(attention(100, true)).toEqual([
      "100 ou mais itens sem custo",
      "100 ou mais itens sem saldo",
      "100 ou mais itens com saldo baixo",
    ]);
  });

  it.each([
    [page(1), "1 item sem saldo"],
    [page(2), "2 itens sem saldo"],
    [page(100, true), "100 ou mais itens sem saldo"],
  ])("faixa do Estoque com %o", (withoutStock, text) => {
    const [first] = stockAttentionLinks({
      unknownCost: page(0),
      withoutStock,
    });
    expect(first?.text).toBe(text);
  });

  it.each([
    [0, null, "0 itens"],
    [1, null, "1 item"],
    [2, null, "2 itens"],
    [2, "cursor", "2 itens · há mais"],
  ])("contagem da lista com %i", (count, nextCursor, text) => {
    const entries = Array.from({ length: count }, () => ({}) as never);
    const state = stockLoaded(
      initialStockListState(),
      { entries, nextCursor },
      "key",
      null
    );
    expect(stockCountText(state)).toBe(text);
  });
});

function empty(overrides: Partial<StockFilters>, costUnavailable = false) {
  return stockEmptyMessage(
    { ...defaultStockFilters, ...overrides },
    costUnavailable
  );
}

describe("vazios e erros do Estoque", () => {
  it.each([
    [
      empty({ query: "azul", stock: "low" }),
      "Nenhum item encontrado para “azul” com estes filtros.",
    ],
    [empty({ query: "azul" }), "Nenhum item com “azul”."],
    [empty({ unknownCost: true }), "Todos os itens têm custo."],
    [
      empty({ stock: "low", unknownCost: true }),
      "Nenhum item sem custo com esse saldo.",
    ],
    [
      empty({ stock: "with_stock" }),
      "Nenhum item com saldo. Tire o filtro para ver os itens e dar entrada no estoque.",
    ],
    [empty({ stock: "low" }), "Nenhum item com saldo baixo."],
    [empty({ stock: "without_stock" }), "Todos os itens têm saldo."],
    [
      empty({ unknownCost: true }, true),
      "Sem conexão. A lista de itens sem custo não carrega agora.",
    ],
    [STOCK_NO_VARIANTS_TITLE, "Nenhum item cadastrado."],
  ])("diz %s", (said, expected) => {
    expect(said).toBe(expected);
  });

  it("falha ao carregar mais", () => {
    const state = stockMoreFailed(
      stockLoaded(
        initialStockListState(),
        { entries: [], nextCursor: "cursor" },
        "key",
        null
      ),
      new Error("x")
    );
    expect(state.moreError).toContain("Não foi possível carregar mais itens");
  });
});

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta",
  quantity: 0,
  variantId: "0199c2d0-0000-7000-8000-000000000002",
  variantText: null,
  version: 3,
};

function refusal(action: StockAction, code: string, reason?: string) {
  return mapStockError(action, {
    code,
    ...(reason === undefined ? {} : { data: { reason } }),
  });
}

describe("os painéis de entrada, contagem, baixa e custo", () => {
  it("ação bloqueada", () => {
    expect(stockActionBlock("cost", target)).toContain(
      "Este item já tem custo"
    );
    expect(
      stockActionBlock("cost", { ...target, movingAverageCost: null })
    ).toBe(
      "Este item está com saldo 0. Para informar o custo, dê entrada no estoque."
    );
    expect(stockActionBlock("write_off", target)).toBe(
      "Não há saldo para baixar: este item está com saldo 0."
    );
  });

  it.each([
    [
      refusal("receive", "CONFLICT", "inventory_quantity_limit"),
      "A quantidade ultrapassa o limite de 2.147.483.647 unidades por item. Reduza a quantidade.",
    ],
    [
      refusal("receive", "CONFLICT", "product_deleted"),
      "O produto deste item foi removido; o estoque não pode mais ser alterado.",
    ],
    [
      refusal("count", "NOT_FOUND", "inventory_variant_not_found"),
      "Este item não existe mais nesta loja.",
    ],
    [
      refusal("write_off", "NOT_FOUND"),
      "Este item não existe mais nesta loja.",
    ],
    [
      refusal("cost", "BAD_REQUEST", "invalid_inventory_count_input"),
      "O Polaris não aceitou o custo: este item já tem custo ou está sem saldo. Atualizamos o saldo.",
    ],
  ])("recusa %#", (failure, message) => {
    expect(failure.message).toBe(message);
  });

  it("outro movimento enquanto a contagem estava aberta", () => {
    const state = startStockCommand("count", target, "2026-10-13");
    const failure = {
      ...refusal("count", "CONFLICT", "inventory_version_conflict"),
      balanceRead: true,
    };
    expect(
      stockFieldRefusal({
        ...state,
        submission: { failure, phase: "failed" },
      })?.message
    ).toContain("Houve outro movimento neste item.");
  });
});
