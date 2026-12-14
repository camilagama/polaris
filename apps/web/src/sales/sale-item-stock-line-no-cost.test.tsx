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
const COST_AFTER_SEPARATOR = /Custo médio: <span[^>]*>R\$\s5,00<\/span>/;
const NBSP = String.fromCharCode(160);
const SEPARATOR = `<span aria-hidden="true">·${NBSP}</span>`;

function render(movingAverageCost: string | null): string {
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
          value: { movingAverageCost, quantity: 6, variantId, version: 1 },
        },
      }}
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
}

describe("a linha de apoio com saldo normal", () => {
  it("sem custo médio conhecido mostra o saldo, o ponto e 'Sem custo cadastrado'", () => {
    const html = render(null);
    const saldo = html.indexOf("Saldo 6");
    const separator = html.indexOf(SEPARATOR);
    const semCusto = html.indexOf("Sem custo cadastrado");
    expect(saldo).toBeGreaterThan(-1);
    expect(separator).toBeGreaterThan(saldo);
    expect(semCusto).toBeGreaterThan(separator);
    expect(html).not.toContain("Custo médio");
  });

  it("com custo médio mostra o saldo, o ponto e 'Custo médio: R$ …'", () => {
    const html = render("5.0000");
    const saldo = html.indexOf("Saldo 6");
    const separator = html.indexOf(SEPARATOR);
    const custo = html.search(COST_AFTER_SEPARATOR);
    expect(saldo).toBeGreaterThan(-1);
    expect(separator).toBeGreaterThan(saldo);
    expect(custo).toBeGreaterThan(separator);
    expect(html).not.toContain("Sem custo cadastrado");
  });
});
