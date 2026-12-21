import type { SaleListEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { filterLocalSales } from "./local-history";
import { emptyHistoryFilters } from "./sale-history-model";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

const sale = (
  n: number,
  overrides: Partial<SaleListEntryReadModel> = {}
): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-10-14T12:00:00.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: uuid(n),
  itemCount: 1,
  occurredAt: "2026-10-14T12:00:00.000Z",
  occurredOn: "2026-10-14",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
  ...overrides,
});

const ids = (rows: readonly SaleListEntryReadModel[]) =>
  filterLocalSales(rows, emptyHistoryFilters).sales.map((item) => item.id);

describe("the customer search of the history read from the device", () => {
  const rows = [
    sale(1, { customerName: "Ângela Souza" }),
    sale(2, { customerName: null }),
  ];

  it("finds the text anywhere in the name, not only at its start", () => {
    const page = filterLocalSales(rows, {
      ...emptyHistoryFilters,
      customer: "gela sou",
    });
    expect(page.sales.map((item) => item.id)).toEqual([uuid(1)]);
  });

  it("never matches a sale that has no customer, whatever the text is", () => {
    const page = filterLocalSales(rows, {
      ...emptyHistoryFilters,
      customer: "x",
    });
    expect(page.sales).toEqual([]);
  });
});

describe("the order of the history read from the device", () => {
  it("puts sales of the same instant in ascending ID order, whatever order the device kept them", () => {
    const first = sale(1);
    const second = sale(2);
    const third = sale(3);
    expect(ids([third, first, second])).toEqual([uuid(1), uuid(2), uuid(3)]);
    expect(ids([second, third, first])).toEqual([uuid(1), uuid(2), uuid(3)]);
  });

  it("ranks the instant before the ID", () => {
    const later = sale(9, { occurredAt: "2026-10-14T13:00:00.000Z" });
    expect(ids([sale(1), later])).toEqual([uuid(9), uuid(1)]);
  });
});
