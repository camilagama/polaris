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
  listedUnitPrice: "10,00",
  productId: "11111111-1111-4111-8111-111111111111",
  quantity: "2",
  variantId,
};
const noop = () => undefined;
const NAME_PARAGRAPH = /<p class="min-w-0 flex-1[^"]*">(.*?)<\/p>/;

function render(cost: string | null, withStock = true): string {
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
      stock={
        withStock
          ? {
              [variantId]: {
                status: "ready",
                value: {
                  movingAverageCost: cost,
                  quantity: 6,
                  variantId,
                  version: 1,
                },
              },
            }
          : {}
      }
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
}

describe("o saldo da linha da variante escolhida", () => {
  it("fica sob o nome, nunca dentro da linha dele, onde o ponto cairia no começo da linha de baixo", () => {
    const html = render("5.0000");
    const name = NAME_PARAGRAPH.exec(html)?.[1] ?? "";
    expect(name).toContain("Camiseta · Preta");
    expect(name).not.toContain("Saldo");
    expect(html).toContain("Saldo 6");
  });

  it("sem leitura de saldo não há linha de apoio nem ponto sobrando", () => {
    const html = render(null, false);
    expect(html).not.toContain("Saldo");
    expect(html).not.toContain("·\u00A0");
  });
});
