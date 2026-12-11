import type { ConfirmedSaleReadModel } from "@polaris/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

const confirm = vi.hoisted(() => vi.fn());

vi.mock("../lib/orpc", () => ({
  orpcClient: { sale: { confirm: (request: unknown) => confirm(request) } },
}));

import { confirmOnServer } from "./confirm-on-server";
import type { Prepared } from "./confirm-outcome";

const productId = "11111111-1111-4111-8111-111111111111";
const variantId = "22222222-2222-4222-8222-222222222222";
const saleId = "77777777-7777-4777-8777-777777777777";

function confirmedSale(replayed: boolean): ConfirmedSaleReadModel {
  return {
    adjustments: [],
    items: [
      {
        chargedUnitPrice: "49.90",
        listedUnitPrice: "49.90",
        position: 0,
        productId,
        productLabel: "Camiseta · Azul / M",
        quantity: 2,
        unitCost: null,
        variantId,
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
    replayed,
    sale: {
      commandId: "00000000-0000-4000-8000-000000000001",
      confirmedAt: "2026-05-01T12:00:01.000Z",
      currency: "BRL",
      id: saleId,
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
  };
}

const prepared = {
  attempt: { commandId: "attempt-1", fingerprint: "f" },
  request: { adjustments: [] },
} as unknown as Prepared;

describe("confirmOnServer when the server records the sale", () => {
  beforeEach(() => {
    confirm.mockReset();
  });

  it("finishes the sale: the form starts over, the attempt is dropped and the confirmed sale is shown", async () => {
    const sale = confirmedSale(false);
    confirm.mockResolvedValue(sale);
    const outcome = await confirmOnServer(prepared);
    expect(confirm).toHaveBeenCalledWith(prepared.request);
    expect(outcome.completed).toBe(true);
    expect(outcome.attempt).toBeNull();
    expect(outcome.prices).toEqual({ day: "2026-05-01", lines: sale.items });
    expect(outcome.submission).toMatchObject({
      phase: "confirmed",
      sale: { headline: "Venda registrada.", saleId },
    });
  });

  it("also finishes when the server says the sale was already confirmed", async () => {
    confirm.mockResolvedValue(confirmedSale(true));
    const outcome = await confirmOnServer(prepared);
    expect(outcome.completed).toBe(true);
    expect(outcome.attempt).toBeNull();
    expect(outcome.submission).toMatchObject({
      phase: "confirmed",
      sale: {
        headline: "Esta venda já estava confirmada. Nada foi duplicado.",
      },
    });
  });
});
