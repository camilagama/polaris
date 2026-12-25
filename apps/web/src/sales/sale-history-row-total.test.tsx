// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SaleHistoryList } from "./sale-history-list";
import type { HistoryRow } from "./sale-history-model";

const ROW: HistoryRow = {
  backdated: false,
  customerInitials: "MA",
  customerText: "Maria",
  dateTimeText: "10/06/2026,\u00A009:00",
  detailHref: "/sales/detail?saleId=1",
  id: "1",
  itemCountText: "e mais 2 itens",
  itemName: "Camiseta",
  methodText: "Pix",
  returnsBadge: null,
  splitPayment: false,
  statusLabel: "Confirmada",
  statusTone: "confirmed",
  totalText: "R$\u00A01.234,50",
};

afterEach(cleanup);

describe("a linha de uma venda no Histórico", () => {
  it("mostra o total da venda, com conexão e sem", () => {
    for (const offline of [false, true]) {
      render(<SaleHistoryList offline={offline} rows={[ROW]} />);

      const row = screen.getByRole("listitem");
      expect(row.textContent).toContain(ROW.totalText);

      cleanup();
    }
  });
});
