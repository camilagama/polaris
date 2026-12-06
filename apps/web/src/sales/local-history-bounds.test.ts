import type { SaleListEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { filterLocalSales } from "./local-history";
import { emptyHistoryFilters } from "./sale-history-model";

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
  occurredAt: `2026-10-${String(10 + n).padStart(2, "0")}T12:00:00.000Z`,
  occurredOn: `2026-10-${String(10 + n).padStart(2, "0")}`,
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

const rows = [sale(1, "Ana"), sale(2, "Bruno"), sale(3, null)];

const ids = (customer: string) =>
  filterLocalSales(rows, { ...emptyHistoryFilters, customer }).sales.map(
    (item) => item.id
  );

describe("the customer filter of the history read from the device", () => {
  it("ignores the spaces around the name the user typed", () => {
    expect(ids(" ana ")).toEqual([uuid(1)]);
    expect(ids("  ANA")).toEqual([uuid(1)]);
    expect(ids("ana   ")).toEqual([uuid(1)]);
  });

  it("treats a filter of only spaces as no filter, sales without a customer included", () => {
    expect(ids("   ")).toEqual([uuid(3), uuid(2), uuid(1)]);
  });
});
