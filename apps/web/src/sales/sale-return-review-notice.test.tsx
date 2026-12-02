import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CancelReviewNotice } from "./sale-cancel-panel";
import { ReturnReviewNotice } from "./sale-return-panel";

vi.mock("../lib/orpc", () => ({ orpcClient: {} }));

const SET_BACK = /<div class="[^"]*border-0[^"]*bg-muted[^"]*p-4/;
const RING = /<div class="[^"]*bg-card/;

describe("ReturnReviewNotice", () => {
  it("says the return cannot be undone, next to the stock line", () => {
    const html = renderToStaticMarkup(
      <ReturnReviewNotice
        noticeRef={null}
        review={{
          lines: [
            {
              key: "p0",
              text: "Calça jeans: devolvidas 1, voltam ao estoque 1",
            },
          ],
          reasonText: "Sem motivo informado",
          totalsText: "Total: 1 devolvidas",
        }}
      />
    );
    expect(html).toContain("Confirme a devolução");
    expect(html).toContain("Não dá para desfazer.");
    expect(html).not.toContain("pelo custo");
    expect(html).not.toContain("A venda é preservada");
  });
});

describe("the review notices, set back into the card", () => {
  it("draw the return review as a muted block without a border", () => {
    const html = renderToStaticMarkup(
      <ReturnReviewNotice
        noticeRef={null}
        review={{ lines: [], reasonText: "Sem motivo", totalsText: "Total: 0" }}
      />
    );
    expect(html).toMatch(SET_BACK);
    expect(html).not.toMatch(RING);
  });

  it("draw the cancellation review as a muted block without a border, with the same words", () => {
    const html = renderToStaticMarkup(
      <CancelReviewNotice noticeRef={null} reasonCode="" reasonNote="" />
    );
    expect(html).toMatch(SET_BACK);
    expect(html).not.toMatch(RING);
    expect(html).toContain("Confirme o cancelamento");
    expect(html).toContain(
      "A venda fica marcada como cancelada e o estoque volta. Não dá para desfazer."
    );
    expect(html).toContain("Motivo: Sem motivo informado");
    expect(html.split("Não dá para desfazer")).toHaveLength(2);
  });

  it("names the reason in the cancellation review when one was chosen", () => {
    const html = renderToStaticMarkup(
      <CancelReviewNotice
        noticeRef={null}
        reasonCode="customer_request"
        reasonNote="Mudou de ideia."
      />
    );
    expect(html).toContain("Motivo: Cliente desistiu");
    expect(html).toContain("Mudou de ideia.");
    expect(html).not.toContain("Sem motivo informado");
  });
});
