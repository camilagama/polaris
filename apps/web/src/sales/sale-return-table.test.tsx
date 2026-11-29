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
      disabled={false}
      draft={DRAFT}
      errors={{ lines: {} }}
      onRestocked={noop}
      onReturned={noop}
      rows={[row]}
    />
  );
}

describe("ReturnTable", () => {
  it("writes the four quantities and the field label with the thousands point", () => {
    const html = render(ROW);
    for (const label of [
      "Vendido",
      "Já devolvido",
      "Já voltou ao estoque",
      "Disponível",
    ]) {
      expect(html).toContain(`data-label="${label}">1.234<`);
    }
    expect(html).toContain('aria-label="Devolvido: Camiseta (até 1.234)"');
    expect(html).not.toContain("1234");
  });

  it("leaves a quantity under a thousand as it is", () => {
    const html = render({ ...ROW, available: 999, sold: 5 });
    expect(html).toContain('data-label="Vendido">5<');
    expect(html).toContain("(até 999)");
  });
});
