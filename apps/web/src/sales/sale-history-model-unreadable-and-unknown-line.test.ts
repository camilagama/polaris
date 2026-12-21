import type {
  SaleDetailReadModel,
  SaleListEntryReadModel,
} from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  emptyHistoryFilters,
  historyFooterView,
  saleDetailView,
} from "./sale-history-model";

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const entry = (totalDue: string): SaleListEntryReadModel => ({
  cancelledAt: null,
  confirmedAt: "2026-05-01T12:00:01.000Z",
  customerId: null,
  customerName: null,
  hasReturns: false,
  id: id(1),
  itemCount: 1,
  occurredAt: "2026-05-01T12:00:00.000Z",
  occurredOn: "2026-05-01",
  paymentMethod: "pix",
  status: "confirmed",
  totalDue,
});

describe("the footer of the history when an amount cannot be read", () => {
  const footer = (totalDue: string) =>
    historyFooterView({
      filters: emptyHistoryFilters,
      listLoading: false,
      offline: false,
      read: { status: "idle" },
      sales: [entry("10.00"), entry(totalDue)],
    });

  it("sums the amounts when every one can be read", () => {
    expect(footer("5.50").value).toBe("R$ 15,50");
  });

  it("shows a dash, not an empty amount", () => {
    expect(footer("sem valor").value).toBe("—");
  });
});

describe("the return history of a sale whose line is not in the sale", () => {
  const detail = (): SaleDetailReadModel => ({
    cancellation: null,
    customer: { customerId: null, version: 0 },
    returnSummary: [
      {
        availableToReturn: 1,
        position: 0,
        restockedQuantity: 0,
        returnedQuantity: 1,
        sold: 2,
      },
    ],
    returns: [
      {
        commandId: id(90),
        id: id(91),
        items: [
          { position: 0, restockedQuantity: 0, returnedQuantity: 1 },
          { position: 4, restockedQuantity: 1, returnedQuantity: 2 },
        ],
        reasonCode: null,
        reasonNote: null,
        returnedAt: "2026-05-02T12:00:00.000Z",
        returnedBy: "user_1",
        saleId: id(70),
      },
    ],
    sale: {
      adjustments: [],
      items: [
        {
          chargedUnitPrice: "49.90",
          listedUnitPrice: "55.00",
          position: 0,
          productId: id(50),
          productLabel: "Camiseta — Azul / M",
          quantity: 2,
          unitCost: null,
          variantId: id(51),
        },
      ],
      payment: {
        amount: "99.80",
        anticipationFee: {
          amount: "0.00",
          fixedAmount: null,
          mode: "not_applicable",
          percentage: null,
        },
        anticipationRequested: false,
        expectedSettlementDays: null,
        installmentPlan: null,
        installments: null,
        method: "pix",
        paymentProfileId: null,
        paymentProfileName: null,
        paymentProfileRuleId: null,
        paymentProfileVersion: null,
        processingFee: {
          amount: null,
          fixedAmount: null,
          mode: "unknown",
          percentage: null,
        },
      },
      sale: {
        commandId: id(60),
        confirmedAt: "2026-05-01T12:00:01.000Z",
        currency: "BRL",
        id: id(70),
        occurredAt: "2026-05-01T12:00:00.000Z",
        occurredOn: "2026-05-01",
        recordedAt: null,
      },
      totals: {
        discountTotal: "0.00",
        freightTotal: "0.00",
        paymentSurchargeTotal: "0.00",
        subtotal: "99.80",
        surchargeTotal: "0.00",
        totalDue: "99.80",
      },
    },
  });

  it("names a returned line by its place in the sale, counting from 1", () => {
    const [entryView] = saleDetailView(detail()).returnsHistory;
    expect(entryView?.lines.map((line) => line.text)).toEqual([
      "Camiseta · Azul / M: 1 devolvida, nenhuma voltou ao estoque",
      "Item 5: 2 devolvidas, 1 voltou ao estoque",
    ]);
  });
});
