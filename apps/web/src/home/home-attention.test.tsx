import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  AttentionBlock,
  AttentionNotes,
  attentionLinesOf,
} from "./home-attention";
import type { Block } from "./use-home";

/** "Precisa de ação": só com item, e o que o conferir do estoque diz quando não há linha vai para uma linha discreta. */

type Stock = Block<{
  unknownCost: { count: number; more: boolean } | null;
  withoutStock: { count: number; more: boolean };
}>;

const ready = (cost: number, empty: number): Stock => ({
  data: {
    unknownCost: { count: cost, more: false },
    withoutStock: { count: empty, more: false },
  },
  status: "ready",
});

const linesOf = (props: {
  refused?: number;
  soldWithoutCost?: number | null;
  stock: Stock;
}) =>
  attentionLinesOf({
    refused: props.refused ?? 0,
    soldWithoutCost: props.soldWithoutCost ?? null,
    stock: props.stock,
  });

const LINK_TAG = /<a [^>]*>/;
const LINK_TAGS = /<a [^>]*>/g;

const block = (props: {
  refused?: number;
  soldWithoutCost?: number | null;
  stock: Stock;
}) =>
  renderToStaticMarkup(
    <AttentionBlock
      lines={attentionLinesOf({
        refused: props.refused ?? 0,
        soldWithoutCost: props.soldWithoutCost ?? null,
        stock: props.stock,
      })}
    />
  );

describe("Precisa de ação", () => {
  it("não aparece sem item, nem para dizer que não há nada a fazer", () => {
    expect(block({ stock: ready(0, 0) })).toBe("");
    expect(block({ stock: { status: "hidden" } })).toBe("");
    expect(block({ stock: { status: "loading" } })).toBe("");
  });

  it("tem o triângulo de aviso no título e o nome 'Precisa de ação'", () => {
    const markup = block({ refused: 1, stock: ready(0, 2) });
    expect(markup).toContain("Precisa de ação");
    expect(markup).not.toContain("Precisa de atenção");
    expect(markup).toContain("text-warning");
    expect(markup).toContain('aria-labelledby="home-attention"');
  });

  it("o item de custo mantém a 2ª linha, e os outros não têm", () => {
    const markup = block({
      refused: 1,
      soldWithoutCost: 3,
      stock: ready(1, 3),
    });
    expect(markup).toContain("1 variante sem custo");
    expect(markup).toContain("Informe para as próximas vendas.");
    expect(markup).toContain("3 variantes sem saldo");
    expect(markup).toContain("1 registro recusado neste aparelho");
    // the other lines have no second line
    expect(markup).not.toContain("Dê entrada no estoque.");
    expect(markup).not.toContain("Corrija e envie de novo.");
    expect(markup.match(/text-muted-foreground text-xs/g)).toHaveLength(1);
  });

  it("o quadrado do ícone: tom de aviso a 10%, neutro em muted, ícone com size-4 (16 px)", () => {
    const markup = block({
      refused: 1,
      soldWithoutCost: 3,
      stock: ready(1, 3),
    });
    const squares = markup.match(/<span[^>]*data-attention-tone[^>]*>/g) ?? [];
    const warning = squares.filter((square) =>
      square.includes('data-attention-tone="warning"')
    );
    const neutral = squares.filter((square) =>
      square.includes('data-attention-tone="neutral"')
    );
    expect(warning).toHaveLength(2);
    expect(neutral).toHaveLength(1);
    for (const square of warning) {
      expect(square).toContain("bg-warning/10");
      expect(square).toContain("text-warning");
    }
    expect(neutral[0]).toContain("bg-muted text-foreground");
    expect(
      markup.match(/data-attention-tone="[a-z]+"><svg[^>]*\bsize-4\b/g)
    ).toHaveLength(3);
    expect(markup).not.toContain("color-mix");
    expect(markup).not.toContain("size-[1.125rem]");
  });

  it("a linha única devolve o recuo do cartão ao link, para o realce ir de borda a borda", () => {
    const single = block({ refused: 1, stock: { status: "hidden" } });
    const link = single.match(LINK_TAG)?.[0] ?? "";
    expect(link).toContain("-mx-(--card-spacing)");
    expect(link).toContain("px-(--card-spacing)");
    expect(link).toContain("focus-ring-inset");
    expect(link).toContain("rounded-xl");
    expect(link).not.toContain("rounded-sm");
  });

  it("as linhas do bloco de duas ou três mantêm o anel por fora e o canto do link", () => {
    const list = block({ refused: 1, stock: ready(0, 2) });
    const links = list.match(LINK_TAGS) ?? [];
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toContain("focus-ring ");
      expect(link).toContain("rounded-sm");
      expect(link).not.toContain("-mx-(--card-spacing)");
    }
  });

  it("no plural diz 'registros recusados'", () => {
    expect(block({ refused: 2, stock: { status: "hidden" } })).toContain(
      "2 registros recusados neste aparelho"
    );
  });
});

describe("a linha discreta do conferir do estoque", () => {
  const notes = (props: { stock: Stock }) =>
    renderToStaticMarkup(<AttentionNotes stock={props.stock} />);

  it("diz que está conferindo e que não deu", () => {
    expect(notes({ stock: { status: "loading" } })).toContain(
      "Conferindo o estoque…"
    );
    expect(
      notes({
        stock: { retryable: true, status: "error" } as Stock,
      })
    ).toContain("Avisos do estoque indisponíveis agora.");
  });

  it("sem conexão não diz nada: o estoque não é lido e a linha do título já diz", () => {
    expect(notes({ stock: { status: "hidden" } })).toBe("");
  });

  it("não diz nada quando o estoque respondeu", () => {
    expect(notes({ stock: ready(0, 0) })).toBe("");
    expect(notes({ stock: ready(1, 1) })).toBe("");
  });
});

describe("attentionLinesOf", () => {
  it("a leitura pronta com itens vira as entradas do custo e do saldo, com o link e o número da leitura", () => {
    expect(linesOf({ soldWithoutCost: 2, stock: ready(4, 7) })).toEqual([
      {
        href: "/inventory?filtro=sem-custo",
        id: "unknown-cost",
        next: "Informe para as próximas vendas.",
        text: "4 variantes sem custo",
      },
      {
        href: "/inventory?filtro=sem-saldo",
        id: "without-stock",
        next: null,
        text: "7 variantes sem saldo",
      },
    ]);
  });

  it("a linha do aparelho vem antes das do estoque", () => {
    expect(
      linesOf({ refused: 1, soldWithoutCost: 2, stock: ready(1, 1) }).map(
        (line) => line.id
      )
    ).toEqual(["device", "unknown-cost", "without-stock"]);
  });

  it("a leitura pronta e vazia não gera linha", () => {
    expect(linesOf({ soldWithoutCost: 2, stock: ready(0, 0) })).toEqual([]);
  });

  it("carregando, falha e sem leitura não dão linha de estoque, e a do aparelho continua", () => {
    const failed: Stock = { retryable: true, status: "error" };
    for (const stock of [
      { status: "loading" },
      failed,
      { status: "hidden" },
    ] as Stock[]) {
      expect(linesOf({ soldWithoutCost: 2, stock })).toEqual([]);
      expect(linesOf({ refused: 2, soldWithoutCost: 2, stock })).toEqual([
        {
          href: "/attention",
          id: "device",
          next: null,
          text: "2 registros recusados neste aparelho",
        },
      ]);
    }
  });
});
