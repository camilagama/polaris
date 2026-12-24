import type { SaleListEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { filterLocalSales } from "./local-history";
import { historyFilters, historyRules } from "./sale-history-filters";
import {
  activeFilterCount,
  emptyHistoryFilters,
  type HistoryFilters,
  historyListRequest,
} from "./sale-history-model";

const ANA = "0199c2d0-0000-7000-8000-000000000071";
const NAMESAKE = "0199c2d0-0000-7000-8000-000000000072";
const byId: HistoryFilters = {
  ...emptyHistoryFilters,
  customer: "Ana",
  customerId: ANA,
};

const sale = (
  id: string,
  customerId: string | null,
  occurredOn: string
): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: `${occurredOn}T12:00:00.000Z`,
  customerId,
  customerName: customerId === null ? null : "Ana",
  hasReturns: false,
  id,
  itemCount: 1,
  occurredAt: `${occurredOn}T12:00:00.000Z`,
  occurredOn,
  paymentMethod: "pix",
  status: "confirmed",
  totalDue: "10.00",
});

describe("o filtro do Histórico por um cliente", () => {
  it("vai ao servidor só pelo identificador, junto dos outros filtros", () => {
    expect(
      historyListRequest(
        "org",
        { ...byId, from: "2026-10-01", status: "cancelled", to: "2026-10-31" },
        50
      )
    ).toEqual({
      customerId: ANA,
      limit: 50,
      occurredFrom: "2026-10-01",
      occurredTo: "2026-10-31",
      offset: 50,
      organizationId: "org",
      status: "cancelled",
    });
  });

  it("conta como um filtro só", () => {
    expect(activeFilterCount(byId)).toBe(1);
  });

  it("na cópia do aparelho separa homônimos, segue os outros filtros e o cliente renomeado", () => {
    const rows = [
      sale("a", ANA, "2026-10-14"),
      sale("b", NAMESAKE, "2026-10-14"),
      sale("c", null, "2026-10-14"),
      sale("d", ANA, "2026-09-01"),
    ];
    const ids = (filters: HistoryFilters) =>
      filterLocalSales(rows, filters).sales.map((row) => row.id);
    expect(ids(byId)).toEqual(["a", "d"]);
    expect(ids({ ...byId, customer: "Ana Lima" })).toEqual(["a", "d"]);
    expect(ids({ ...byId, from: "2026-10-01", to: "2026-10-31" })).toEqual([
      "a",
    ]);
  });

  it("mexer em outra pílula mantém o cliente; editar a dele, mesmo com o mesmo texto, não", () => {
    const shown = historyRules(byId);
    expect(
      historyFilters(
        [...shown, { fieldId: "status", value: "cancelled" }],
        shown,
        ANA
      )
    ).toMatchObject({ customer: "Ana", customerId: ANA, status: "cancelled" });
    expect(
      historyFilters([{ fieldId: "customer", value: "Ana" }], shown, ANA)
        .customerId
    ).toBeUndefined();
    expect(historyFilters([], shown, ANA).customerId).toBeUndefined();
  });
});
