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
const NBSP = String.fromCodePoint(0xa0);
const SEPARATOR = /<span aria-hidden="true"[^>]*>([^<]*)<\/span>/;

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
            movingAverageCost: "5.0000",
            quantity: 6,
            variantId,
            version: 1,
          },
        },
      }}
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
}

describe("o separador da linha da variante escolhida", () => {
  it("prende o ponto ao custo com espaço inseparável depois dele", () => {
    const html = render();
    expect(html).toContain("Saldo 6");
    const separators = [...html.matchAll(new RegExp(SEPARATOR, "g"))].map(
      (match) => match[1]
    );
    expect(separators).toContain(`·${NBSP}`);
  });
});
