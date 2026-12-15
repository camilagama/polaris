import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { ItemDraft, Loadable } from "./sale-form-model";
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
const SEPARATOR = "\u00B7\u00A0";
const STATUS_SPAN =
  /<span([^>]*)id="sale-item-d1-stock"([^>]*)>([^<]*)<\/span>/;

interface Balance {
  movingAverageCost: string | null;
  quantity: number;
  variantId: string;
  version: number;
}

function render(load: Loadable<Balance>): string {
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
      stock={{ [variantId]: load }}
      stockWarning={undefined}
      summaryLine={undefined}
    />
  );
}

function ready(quantity: number, cost: string | null): Loadable<Balance> {
  return {
    status: "ready",
    value: { movingAverageCost: cost, quantity, variantId, version: 1 },
  };
}

function statusSpan(html: string) {
  const match = STATUS_SPAN.exec(html);
  expect(match).not.toBeNull();
  return { attributes: `${match?.[1]}${match?.[2]}`, text: match?.[3] ?? "" };
}

describe("a linha de apoio da variante escolhida: o ponto só aparece antes de um custo", () => {
  it("com o saldo lido e o custo conhecido, o ponto separa o saldo do custo", () => {
    const html = render(ready(6, "5.0000"));
    expect(statusSpan(html).text).toBe("Saldo 6");
    expect(html.indexOf("Saldo 6")).toBeGreaterThan(-1);
    expect(html.indexOf(SEPARATOR)).toBeGreaterThan(html.indexOf("Saldo 6"));
    expect(html.indexOf("Custo médio:")).toBeGreaterThan(
      html.indexOf(SEPARATOR)
    );
  });

  it("sem estoque (saldo 0), a frase fica sozinha, sem ponto no fim", () => {
    const html = render(ready(0, null));
    expect(statusSpan(html).text).toContain("Sem estoque: saldo 0.");
    expect(html).not.toContain(SEPARATOR);
    expect(html).not.toContain("Custo médio:");
  });

  it("com a leitura do saldo falhada, a frase fica sozinha, sem ponto no fim", () => {
    const html = render({
      message: "Não deu para consultar.",
      status: "error",
    });
    expect(statusSpan(html).text).toContain("Não deu para consultar.");
    expect(html).not.toContain(SEPARATOR);
  });

  it("com a leitura do saldo em andamento, a frase fica sozinha, sem ponto no fim", () => {
    const html = render({ status: "loading" });
    expect(statusSpan(html).text).toBe("Consultando estoque…");
    expect(html).not.toContain(SEPARATOR);
  });
});

describe("a cor do aviso de estoque na linha de apoio", () => {
  it("o aviso (saldo 0 ou leitura falhada) leva a cor de aviso", () => {
    const loads: Loadable<Balance>[] = [
      ready(0, null),
      { message: "Não deu para consultar.", status: "error" },
    ];
    for (const load of loads) {
      expect(statusSpan(render(load)).attributes).toContain("text-warning");
    }
  });

  it("o saldo normal e a consulta em andamento não levam a cor de aviso", () => {
    const loads: Loadable<Balance>[] = [
      ready(6, "5.0000"),
      { status: "loading" },
    ];
    for (const load of loads) {
      expect(statusSpan(render(load)).attributes).not.toContain("text-warning");
    }
  });
});
