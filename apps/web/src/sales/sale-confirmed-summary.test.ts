import type { ConfirmedSaleReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import { confirmedSaleView } from "./sale-form-model";
import {
  historyLoaded,
  historyRows,
  initialHistoryState,
} from "./sale-history-model";

const ID = "11111111-1111-4111-8111-111111111111";

const item = (position: number, quantity: number) => ({
  chargedUnitPrice: "10.00",
  listedUnitPrice: "10.00",
  position,
  productId: ID,
  productLabel: `Produto ${position}`,
  quantity,
  unitCost: null,
  variantId: ID,
});

const fee = {
  amount: "0.00",
  fixedAmount: null,
  mode: "not_applicable",
  percentage: null,
} as const;

const sale = (
  quantities: number[],
  amount: string
): ConfirmedSaleReadModel => ({
  adjustments: [],
  items: quantities.map((quantity, position) => item(position, quantity)),
  payment: {
    amount,
    anticipationFee: fee,
    anticipationRequested: false,
    expectedSettlementDays: null,
    installmentPlan: null,
    installments: null,
    method: "pix",
    paymentProfileId: null,
    paymentProfileName: null,
    paymentProfileRuleId: null,
    paymentProfileVersion: null,
    processingFee: fee,
  },
  replayed: false,
  sale: {
    commandId: ID,
    confirmedAt: "2026-05-01T12:00:01.000Z",
    currency: "BRL",
    id: ID,
    occurredAt: "2026-05-01T12:00:00.000Z",
    occurredOn: "2026-05-01",
    recordedAt: null,
  },
  totals: {
    discountTotal: "0.00",
    freightTotal: "0.00",
    paymentSurchargeTotal: "0.00",
    subtotal: amount,
    surchargeTotal: "0.00",
    totalDue: amount,
  },
});

describe("the figure beside the total of the receipt", () => {
  it("counts the lines of the sale, not the sum of their quantities", () => {
    const view = confirmedSaleView(sale([2, 3, 1], "60.00"));
    expect(view.summary).toEqual({ itemCount: 3 });
  });

  it("counts one line of quantity 1200 as one", () => {
    const view = confirmedSaleView(sale([1200], "12000.50"));
    expect(view.summary.itemCount).toBe(1);
  });

  it("agrees with the lines the receipt shows, and does not claim what was received", () => {
    const view = confirmedSaleView(sale([4, 5], "90.00"));
    expect(view.items).toHaveLength(2);
    expect(view.summary.itemCount).toBe(2);
    expect(Object.keys(view.summary)).toEqual(["itemCount"]);
  });

  it("shows the same number as the history row of a sale read without the item's name: one line of quantity 2 is 1", () => {
    const detail = confirmedSaleView(sale([2], "20.00"));
    const [row] = historyRows(
      historyLoaded(
        initialHistoryState(),
        {
          hasMore: false,
          sales: [
            {
              cancelledAt: null,
              confirmedAt: "2026-05-01T12:00:01.000Z",
              customerId: null,
              customerName: null,
              hasReturns: false,
              id: ID,
              itemCount: 1,
              occurredAt: "2026-05-01T12:00:00.000Z",
              occurredOn: "2026-05-01",
              paymentMethod: "pix",
              status: "confirmed",
              totalDue: "20.00",
            },
          ],
        },
        "filtro-a"
      )
    );
    expect(detail.summary.itemCount).toBe(1);
    expect(row?.itemCountText).toBe(`${detail.summary.itemCount} item`);
  });
});

describe("the lines of the items of a confirmed sale", () => {
  const withPrices = (charged: string, listed: string) => {
    const base = sale([2], "20.00");
    return confirmedSaleView({
      ...base,
      items: base.items.map((line) => ({
        ...line,
        chargedUnitPrice: charged,
        listedUnitPrice: listed,
      })),
    });
  };

  it("gives the quantity with the charged price, the table price and the total of the item as separate parts", () => {
    const [line] = withPrices("114.95", "139.90").items;
    expect(line).toMatchObject({
      chargedText: "2 × R$ 114,95",
      listedAmount: "R$ 139,90",
      totalText: "R$ 229,90",
    });
    expect(line).not.toHaveProperty("detail");
  });

  it("writes a quantity of four digits with the thousands dot", () => {
    const base = sale([1234], "2468.00");
    const [line] = confirmedSaleView({
      ...base,
      items: base.items.map((entry) => ({
        ...entry,
        chargedUnitPrice: "2.00",
        listedUnitPrice: "2.00",
      })),
    }).items;
    expect(line?.chargedText).toBe("1.234 × R$ 2,00");
  });

  it("leaves the table price out when it is the charged price", () => {
    const [line] = withPrices("114.95", "114.95").items;
    expect(line?.listedAmount).toBeNull();
    expect(line?.chargedText).toBe("2 × R$ 114,95");
  });

  it("keeps the table price when the charge is above it", () => {
    expect(withPrices("150.00", "139.90").items[0]?.listedAmount).toBe(
      "R$ 139,90"
    );
  });
});
