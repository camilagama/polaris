import { createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConfirmedSalePanel } from "./sale-confirmed-panel";
import type { ConfirmedSaleView } from "./sale-form-model";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));
// Node has a `navigator` without `onLine`, which reads as no connection
vi.mock("../lib/browser-connection", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/browser-connection")>()),
  useConnectionOnline: () => true,
}));

const MUTED_BLOCK = /<div class="[^"]*bg-muted[^"]*" data-slot="inset-block"/g;
const BORDERED_BLOCK = /<div class="[^"]*border[^"]*" data-slot="inset-block"/;
const HOME_LINK = /<a [^>]*aria-label="Ver o Início"[^>]*>Início<\/a>/;
const RESULT_LINK = /<a [^>]*aria-label="Ver o Resultado"[^>]*>Resultado<\/a>/;
const SALE_LABEL = /<dt class="([^"]*)">Data da venda<\/dt>/;
const MORE_DETAILS =
  /<button[^>]*aria-expanded="false"[^>]*>Mais detalhes<svg[^>]*aria-hidden="true"[^>]*>.*?<\/svg><\/button>/;
const SALE_ROW_LABEL = /<dt[^>]*>Venda<\/dt>/;
const SALE_ID = "77777777-7777-4777-8777-777777777777";

const SALE: ConfirmedSaleView = {
  headline: "Venda confirmada.",
  items: [],
  note: "O método não comprova o recebimento.",
  paymentDetails: [],
  replayed: false,
  saleDetails: [
    { label: "Venda", tone: "plain", value: SALE_ID },
    { label: "Data da venda", tone: "plain", value: "15/10/2026" },
  ],
  saleId: SALE_ID,
  summary: { itemCount: 2 },
  totals: [],
};

const LINE = "1ª venda registrada. Veja o Hoje no <a ";

const render = (firstSale: boolean) =>
  renderToStaticMarkup(
    <ConfirmedSalePanel
      firstSale={firstSale}
      organizationId="loja-a"
      panelRef={createRef()}
      sale={SALE}
    />
  );

describe("the panel of a confirmed sale", () => {
  it("says it was the first sale, with the two links, as the last line of the card", () => {
    const html = render(true);
    expect(html).toContain(LINE);
    expect(html).toMatch(HOME_LINK);
    expect(html).toMatch(RESULT_LINK);
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain(" e o resultado estimado em ");
    expect(html.lastIndexOf("1ª venda registrada")).toBeGreaterThan(
      html.indexOf("Ver detalhes e histórico da venda")
    );
    expect(html.lastIndexOf("Resultado</a>.")).toBeGreaterThan(
      html.indexOf("Associar cliente")
    );
  });

  it("has the line described by the panel, with no figure and no promise of profit", () => {
    const html = render(true);
    expect(html).toContain('aria-describedby="sale-first-sale-line"');
    expect(html).toContain('id="sale-first-sale-line"');
    const line = html.slice(
      html.indexOf(">", html.indexOf('id="sale-first-sale-line"')) + 1
    );
    const text = line
      .slice(0, line.indexOf("</p>"))
      .split("<")
      .map((part) => part.slice(part.indexOf(">") + 1))
      .join("");
    expect(text).toBe(
      "1ª venda registrada. Veja o Hoje no Início e o resultado estimado em Resultado."
    );
    expect(text).not.toContain("R$");
    expect(text).not.toContain("lucro");
    expect(html).not.toContain("animate");
  });

  it("writes the label of the dates at 13 px, muted, not at 12 px", () => {
    const html = render(false);
    const label = html.match(SALE_LABEL)?.[1]?.split(" ");
    expect(label).toEqual(
      expect.arrayContaining(["text-muted-foreground", "text-support"])
    );
    expect(label).not.toContain("text-xs");
  });

  it("keeps the code of the sale out of the dates and behind Mais detalhes, as the detail does", () => {
    const html = render(false);
    expect(html).not.toMatch(SALE_ROW_LABEL);
    expect(html).toMatch(MORE_DETAILS);
    const more = html.indexOf("Mais detalhes");
    const label = html.indexOf("Identificador da venda");
    expect(label).toBeGreaterThan(more);
    expect(html.indexOf("Data da venda")).toBeLessThan(more);
    expect(html.indexOf(`>${SALE_ID}</span>`)).toBeGreaterThan(label);
  });

  it("offers the whole label of the button that opens the customer, with no (opcional)", () => {
    const html = render(false);
    expect(html).toContain(">Associar cliente</button>");
    expect(html).not.toContain("(opcional)");
  });

  it("gives the two links a 44 px area to touch", () => {
    const links = render(true).match(/<a [^>]*aria-label="Ver o [^>]*>/g);
    expect(links).toHaveLength(2);
    for (const link of links ?? []) {
      expect(link).toContain("touch-hit");
    }
  });

  it("sets the dates back as a muted block without a border, and draws no empty block for no payment details", () => {
    const html = render(false);
    expect(html.match(MUTED_BLOCK)).toHaveLength(1);
    expect(html).not.toMatch(BORDERED_BLOCK);
  });

  it("has no line on any other sale", () => {
    const html = render(false);
    expect(html).not.toContain("1ª venda registrada");
    expect(html).not.toContain("aria-describedby");
    expect(html).not.toContain("Ver o Início");
  });
});
