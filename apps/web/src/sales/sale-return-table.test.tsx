import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { ReturnDraft, ReturnTableRow } from "./sale-return-model";
import { ReturnTable } from "./sale-return-table";

const ROW: ReturnTableRow = {
  available: 1234,
  label: "Camiseta",
  position: 0,
  restocked: 1234,
  returned: 1234,
  sold: 1234,
};

const DRAFT: ReturnDraft = {
  lines: [
    {
      available: 1234,
      label: "Camiseta",
      position: 0,
      restocked: "",
      restockedTouched: false,
      returned: "",
    },
  ],
  reasonCode: "",
  reasonNote: "",
};

const noop = () => undefined;

function render(row: ReturnTableRow) {
  return renderToStaticMarkup(
    <ReturnTable
      draft={DRAFT}
      errors={{ lines: {} }}
      onRestocked={noop}
      onReturned={noop}
      rows={[row]}
    />
  );
}

const READINGS_THOUSANDS =
  /Vendido <span[^>]*>1\.234<\/span> · já devolvido <span[^>]*>1\.234<\/span> · já voltou ao estoque <span[^>]*>1\.234<\/span> · disponível <span[^>]*>1\.234<\/span>/;
const SOLD_FIVE = /Vendido <span[^>]*>5<\/span>/;

describe("ReturnTable", () => {
  it("writes the quantities and the field name with the thousands point", () => {
    const html = render(ROW);
    expect(html).toMatch(READINGS_THOUSANDS);
    expect(html).toContain('aria-label="Devolver agora: Camiseta (até 1.234)"');
    expect(html).not.toContain("1234");
  });

  it("leaves a quantity under a thousand as it is", () => {
    const html = render({ ...ROW, available: 999, sold: 5 });
    expect(html).toMatch(SOLD_FIVE);
    expect(html).toContain("(até 999)");
  });
});
