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
  request: {
    adjustments: [
      { kind: "discount", value: { amount: "5.00", type: "amount" } },
      { kind: "freight", value: { amount: "12.50", type: "amount" } },
    ],
  },
} as unknown as Prepared;

describe("confirmOnServer request and retry state", () => {
  beforeEach(() => {
    confirm.mockReset();
  });

  it("sends the prepared request with every adjustment the shopkeeper chose", async () => {
    confirm.mockResolvedValue(confirmedSale(false));
    const outcome = await confirmOnServer(prepared);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(confirm.mock.calls[0]?.[0]).toEqual({
      ...prepared.request,
      adjustments: [
        { kind: "discount", value: { amount: "5.00", type: "amount" } },
        { kind: "freight", value: { amount: "12.50", type: "amount" } },
      ],
    });
    expect(outcome.completed).toBe(true);
  });

  it("keeps the same attempt and shows no prices when the connection drops, so the retry cannot duplicate the sale", async () => {
    confirm.mockRejectedValue(new TypeError("Failed to fetch"));
    const outcome = await confirmOnServer(prepared);
    expect(confirm).toHaveBeenCalledWith(prepared.request);
    expect(outcome.completed).toBe(false);
    expect(outcome.attempt).toBe(prepared.attempt);
    expect(outcome.prices).toBeNull();
    expect(outcome.submission).toMatchObject({ phase: "locked" });
  });

  it("keeps the same attempt and shows no prices when the server refuses the sale for going over the stock limit", async () => {
    confirm.mockRejectedValue({
      code: "BAD_REQUEST",
      data: { reason: "inventory_quantity_limit" },
    });
    const outcome = await confirmOnServer(prepared);
    expect(outcome.completed).toBe(false);
    expect(outcome.attempt).toBe(prepared.attempt);
    expect(outcome.prices).toBeNull();
    expect(outcome.submission).toMatchObject({ phase: "failed" });
  });

  it("drops the attempt when the server says the sale date is in the future, so the next try starts a new sale", async () => {
    confirm.mockRejectedValue({
      code: "BAD_REQUEST",
      data: { reason: "sale_occurred_in_future" },
    });
    const outcome = await confirmOnServer(prepared);
    expect(outcome.completed).toBe(false);
    expect(outcome.attempt).toBeNull();
    expect(outcome.prices).toBeNull();
  });
});
