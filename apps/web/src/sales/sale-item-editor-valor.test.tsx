import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ItemDraft } from "./sale-form-model";
import { ItemEditor } from "./sale-item-editor";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const variantId = "22222222-2222-4222-8222-222222222222";
const item: ItemDraft = {
  chargedUnitPrice: "10,00",
  draftId: "d1",
  label: "Camiseta · Preta",
  listedUnitPrice: "20,00",
  productId: "11111111-1111-4111-8111-111111111111",
  quantity: "2",
  variantId,
};
const noop = () => undefined;
const COST_LINE =
  /<p class="[^"]*text-support[^"]*">(?:<span[^>]*>Saldo 6<\/span> <span[^>]*>[^<]*<\/span>)?(Custo médio:.*?)<\/p>/;
const NEGOTIATION =
  /<span class="block text-muted-foreground text-support">(.*?)<\/span>/;
const MONO = /\bfont-mono\b/;
const TOTAL = /<span class="[^"]*font-semibold[^"]*">(.*?)<\/span><\/div>/;

function render(): string {
  return renderToStaticMarkup(
    <ItemEditor
      canAdjustStock={false}
      canRemove={false}
      errors={{}}
      index={0}
      item={item}
      localSearch={undefined}
      onChange={noop}
      onPick={noop}
      onRemove={noop}
      organizationId="org"
      priceHint={null}
      stock={{
        [variantId]: {
          status: "ready",
          value: {
            movingAverageCost: "62.4000",
            quantity: 6,
            variantId,
            version: 1,
          },
        },
      }}
      stockWarning={undefined}
      summaryLine={{
        draftId: "d1",
        label: "Camiseta · Preta",
        lineTotalText: "R$ 20,00",
        negotiationText: "R$ 10,00 abaixo da tabela, por unidade.",
        priceText: "R$ 10,00",
        quantity: 2,
      }}
    />
  );
}

describe("o valor na frase da linha da variante escolhida", () => {
  it("'Custo médio: R$ 62,40.' sai em Geist, sem o vão do mono", () => {
    const line = COST_LINE.exec(render())?.[1] ?? "";
    expect(line).toContain("R$ 62,40");
    expect(line).not.toMatch(MONO);
  });

  it("a negociação sai em Geist e só o total da linha fica em mono", () => {
    const html = render();
    const negotiation = NEGOTIATION.exec(html)?.[1] ?? "";
    expect(negotiation).toContain("R$ 10,00");
    expect(negotiation).not.toMatch(MONO);
    expect(TOTAL.exec(html)?.[1]).toMatch(MONO);
  });
});
