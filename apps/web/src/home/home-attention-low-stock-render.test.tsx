import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AttentionBlock, attentionLinesOf } from "./home-attention";
import type { HomeState } from "./use-home";

const TEXT_SPAN = /<span class="([^"]*)">3 variantes com saldo baixo<\/span>/;

type Stock = HomeState["stock"];

const readyWith = (lowStock: number | null): Stock => ({
  data: {
    ...(lowStock === null
      ? {}
      : { lowStock: { count: lowStock, more: false } }),
    unknownCost: null,
    withoutStock: { count: 0, more: false },
  },
  status: "ready",
});

const html = (stock: Stock, refused = 0) =>
  renderToStaticMarkup(
    <AttentionBlock
      lines={attentionLinesOf({ refused, soldWithoutCost: null, stock })}
    />
  );

describe("a linha de saldo baixo desenhada em Precisa de ação", () => {
  it("avulsa: o link leva ao Estoque em Baixo e o texto quebra sem palavra sozinha", () => {
    const markup = html(readyWith(3));
    expect(markup).toContain('href="/inventory?filtro=saldo-baixo"');
    const text = markup.match(TEXT_SPAN)?.[1] ?? "";
    expect(text).toContain("text-pretty");
  });

  it("com uma linha de recusados vira bloco de duas linhas", () => {
    const markup = html(readyWith(1), 2);
    expect(markup).toContain("2 registros recusados neste aparelho");
    expect(markup).toContain("1 variante com saldo baixo");
  });

  it.each<[string, Stock]>([
    ["lendo", { status: "loading" }],
    ["leitura falha", { retryable: true, status: "error" }],
    ["sem a leitura de baixo", readyWith(null)],
    ["nenhuma variante baixa", readyWith(0)],
  ])("%s: não há linha nem número de saldo baixo", (_name, stock) => {
    expect(html(stock)).not.toContain("saldo baixo");
  });
});
