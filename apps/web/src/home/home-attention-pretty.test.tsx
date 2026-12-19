import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AttentionBlock, attentionLinesOf } from "./home-attention";

type Stock = Parameters<typeof attentionLinesOf>[0]["stock"];

const ready = (cost: number, empty: number): Stock => ({
  data: {
    unknownCost: { count: cost, more: false },
    withoutStock: { count: empty, more: false },
  },
  status: "ready",
});

const html = (input: {
  refused: number;
  soldWithoutCost: number | null;
  stock: Stock;
}) => renderToStaticMarkup(<AttentionBlock lines={attentionLinesOf(input)} />);

const MEDIUM_SPAN = /<span class="([^"]*font-medium[^"]*)">/g;

const mediumClasses = (markup: string) =>
  [...markup.matchAll(MEDIUM_SPAN)].map((match) => match[1]?.split(" ") ?? []);

describe("palavra sozinha na última linha, em Precisa de ação", () => {
  it("a linha avulsa traz text-pretty no texto", () => {
    const found = mediumClasses(
      html({ refused: 0, soldWithoutCost: null, stock: ready(0, 15) })
    );
    expect(found).toHaveLength(1);
    expect(found[0]).toContain("text-pretty");
  });

  it("cada linha do bloco traz text-pretty no texto", () => {
    const found = mediumClasses(
      html({ refused: 2, soldWithoutCost: 4, stock: ready(3, 15) })
    );
    expect(found).toHaveLength(3);
    for (const classes of found) {
      expect(classes).toContain("text-pretty");
    }
  });
});
