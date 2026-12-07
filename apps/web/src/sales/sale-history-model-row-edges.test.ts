import type { SaleListEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  emptyHistoryFilters,
  historyLoaded,
  historyRows,
  initialHistoryState,
  periodTotalPeriod,
} from "./sale-history-model";

const sale = (customerName: string): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-05-01T12:00:01.000Z",
  customerId: "a0000000-0000-4000-8000-000000000001",
  customerName,
  hasReturns: false,
  id: "00000000-0000-4000-8000-000000000001",
  itemCount: 1,
  occurredAt: "2026-05-01T12:00:00.000Z",
  occurredOn: "2026-05-01",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

describe("the row of a sale in the history", () => {
  it("takes the initials of a customer name that has spaces around it and between the words", () => {
    const state = historyLoaded(
      initialHistoryState(),
      { hasMore: false, sales: [sale("  ana\t \tsouza  ")] },
      "key"
    );
    expect(historyRows(state)[0]?.customerInitials).toBe("AS");
  });
});

describe("the period total of the history", () => {
  it("still reads the period when the search box holds only spaces", () => {
    expect(
      periodTotalPeriod({
        ...emptyHistoryFilters,
        from: "2026-05-01",
        query: "   ",
        to: "2026-05-31",
      })
    ).toEqual({ from: "2026-05-01", to: "2026-05-31" });
  });
});
