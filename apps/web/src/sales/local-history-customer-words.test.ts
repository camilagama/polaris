import type { SaleListEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { filterLocalSales } from "./local-history";
import { emptyHistoryFilters, HISTORY_QUERY_MAX } from "./sale-history-model";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const sale = (
  n: number,
  customerName: string | null
): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:00.000Z",
  customerId: customerName === null ? null : uuid(90 + n),
  customerName,
  hasReturns: false,
  id: uuid(n),
  itemCount: 1,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

const rows = [
  sale(1, "Maria de Souza Silva"),
  sale(2, "Maria Souza"),
  sale(3, null),
];

const ids = (customer: string) =>
  filterLocalSales(rows, { ...emptyHistoryFilters, customer }).sales.map(
    (item) => item.id
  );

describe("o filtro Cliente do Histórico lido do aparelho", () => {
  it.each(["maria silva", "silva maria", "  SILVA \t\u00a0 María "])(
    "AC-3: %j acha Maria de Souza Silva e não acha Maria Souza",
    (query) => {
      expect(ids(query)).toEqual([uuid(1)]);
    }
  );

  it("AC-4: uma palavra só acha as duas", () => {
    expect(ids("souza")).toEqual([uuid(1), uuid(2)]);
  });

  it("separa as palavras depois do corte de 100 caracteres", () => {
    const typed = `silva${" ".repeat(HISTORY_QUERY_MAX - 5)}lima`;
    expect(ids(typed)).toEqual([uuid(1)]);
  });
});
