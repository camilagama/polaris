import type { SaleDetailReadModel } from "@polaris/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

import { saleDetailAnswers } from "../../e2e-pwa/sale-detail-fixture";
import { ItemName } from "./confirmed-sale-parts";
import { ReadyDetailTop } from "./sale-detail-page";
import { saleDetailView } from "./sale-history-model";

const NOTE = "Pediu o cancelamento antes da entrega.";
const BOX_OF_M =
  'Camiseta <span class="inline-block max-w-full"><span class="whitespace-nowrap">· </span>Azul / M</span>';
const ROW = /<div class="([^"]*)"><dt [^>]*>([^<]*)<\/dt>/g;

function cancelled(reasonNote: string | null): SaleDetailReadModel {
  const detail = saleDetailAnswers({
    situation: "cancelled",
    withReturn: false,
  })["sale/get"] as SaleDetailReadModel;
  const { cancellation } = detail;
  if (!cancellation) {
    throw new Error("the fixture is not cancelled");
  }
  return { ...detail, cancellation: { ...cancellation, reasonNote } };
}

/** The rows of the card of the cancellation: its label and whether it takes the whole width from 640 px. */
function cardRows(detail: SaleDetailReadModel) {
  const html = renderToStaticMarkup(
    <ReadyDetailTop detail={detail} refreshing={false} />
  );
  const card = html.slice(html.indexOf('aria-label="Venda cancelada"'));
  const list = card.slice(0, card.indexOf("</dl>"));
  return [...list.matchAll(ROW)].map(([, className = "", label]) => ({
    label,
    wide: className.split(" ").includes("sm:col-span-2"),
  }));
}

describe("o nome do item com a variante", () => {
  const draw = (label: string, end?: string) =>
    renderToStaticMarkup(<ItemName end={end ?? ""} label={label} />);

  it("o ponto e a variante ficam numa caixa só, com o texto de antes", () => {
    expect(draw("Camiseta · Azul / M")).toBe(BOX_OF_M);
  });

  it("o item sem variante continua sem ponto e sem caixa", () => {
    expect(draw("Camiseta")).toBe("Camiseta");
    expect(draw("Camiseta", ":")).toBe("Camiseta:");
  });

  it("separa no último ponto e leva a pontuação junto da variante", () => {
    expect(draw("Kit · Verão · Azul", ":")).toBe(
      'Kit · Verão <span class="inline-block max-w-full"><span class="whitespace-nowrap">· </span>Azul:</span>'
    );
  });

  it("a linha da devolução guarda o item à parte do texto inteiro", () => {
    const detail = saleDetailAnswers({ withReturn: true })[
      "sale/get"
    ] as SaleDetailReadModel;
    const line = saleDetailView(detail).returnsHistory[0]?.lines[0];
    expect(line?.label).toBe("Calça jeans · 42");
    expect(line?.text).toBe(
      "Calça jeans · 42: 1 devolvida, nenhuma voltou ao estoque"
    );
  });
});

describe("o cartão do cancelamento", () => {
  it('"Observação" vem antes de "Estoque", as duas na largura inteira', () => {
    expect(cardRows(cancelled(NOTE))).toEqual([
      { label: "Cancelada em", wide: false },
      { label: "Motivo", wide: false },
      { label: "Observação", wide: true },
      { label: "Estoque", wide: true },
    ]);
  });

  it('sem observação, só "Estoque" toma a largura inteira', () => {
    expect(cardRows(cancelled(null))).toEqual([
      { label: "Cancelada em", wide: false },
      { label: "Motivo", wide: false },
      { label: "Estoque", wide: true },
    ]);
  });
});
