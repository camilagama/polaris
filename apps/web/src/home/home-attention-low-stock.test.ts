import { describe, expect, it } from "vitest";
import { attentionLines, type AttentionInput } from "./home-model";

const NONE: AttentionInput = {
  refused: 0,
  soldWithoutCost: null,
  unknownCost: null,
  withoutStock: null,
};

const page = (count: number, more = false) => ({ count, more });

const ids = (input: Partial<AttentionInput>) =>
  attentionLines({ ...NONE, ...input }).map((line) => line.id);

describe("a linha de saldo baixo em Precisa de ação", () => {
  it("sozinha: texto no plural, link do filtro Baixo e sem segunda linha", () => {
    expect(attentionLines({ ...NONE, lowStock: page(3) })).toEqual([
      {
        href: "/inventory?filtro=saldo-baixo",
        id: "low-stock",
        next: null,
        text: "3 variantes com saldo baixo",
      },
    ]);
  });

  it("no singular com uma variante", () => {
    expect(attentionLines({ ...NONE, lowStock: page(1) })[0]?.text).toBe(
      "1 variante com saldo baixo"
    );
  });

  it("com a página cheia diz '100 ou mais'", () => {
    expect(
      attentionLines({ ...NONE, lowStock: page(100, true) })[0]?.text
    ).toBe("100 ou mais variantes com saldo baixo");
  });

  it("entra depois de 'sem saldo', nunca antes", () => {
    expect(ids({ lowStock: page(2), withoutStock: page(4) })).toEqual([
      "without-stock",
      "low-stock",
    ]);
  });

  it("com recusado, sem custo e sem saldo a linha de baixo fica de fora (teto de 3) e a ordem das três não muda", () => {
    expect(
      ids({
        lowStock: page(2),
        refused: 1,
        soldWithoutCost: 5,
        unknownCost: page(1),
        withoutStock: page(4),
      })
    ).toEqual(["device", "unknown-cost", "without-stock"]);
  });

  it("com recusado e sem saldo, ela é a terceira", () => {
    expect(
      ids({ lowStock: page(2), refused: 2, withoutStock: page(4) })
    ).toEqual(["device", "without-stock", "low-stock"]);
  });

  it.each([
    ["aviso desligado ou sem leitura (null)", null],
    ["leitura que não veio (ausente)", undefined],
    ["nenhuma variante baixa", page(0)],
  ])("%s: nenhuma linha e nenhum número", (_name, lowStock) => {
    expect(attentionLines({ ...NONE, lowStock })).toEqual([]);
  });

  it("sem a leitura de baixo, as linhas de hoje saem iguais", () => {
    const input: AttentionInput = {
      refused: 1,
      soldWithoutCost: 5,
      unknownCost: page(1),
      withoutStock: page(4),
    };
    expect(attentionLines(input)).toEqual(
      attentionLines({ ...input, lowStock: null })
    );
  });
});
