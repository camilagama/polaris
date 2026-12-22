import { InvalidSaleSnapshotError } from "@polaris/domain/sales/sale";
import { SaleAdjustmentLimitError } from "@polaris/domain/sales/sale-adjustments";
import { InvalidSalePaymentError } from "@polaris/domain/sales/sale-payment";
import { describe, expect, it, vi } from "vitest";
import { InvalidSyncPayloadError } from "../push";
import { createSaleConfirmHandler } from "./sale-confirm";

const commandId = "0199c2d0-0000-7000-8000-0000000000a1";
const identity = {
  capability: "sync:push",
  organizationId: "org-1",
  role: "owner",
  userId: "user-1",
};
const item = {
  chargedUnitPrice: "19.90",
  listedUnitPrice: "20.00",
  quantity: 2,
  variantId: "0199c2d0-0000-7000-8000-0000000000b2",
};
const sale = {
  adjustments: [
    { kind: "discount", value: { amount: "1.00", type: "fixed" } },
    { kind: "freight", value: { amount: "7.50", type: "fixed" } },
  ],
  items: [
    item,
    {
      ...item,
      quantity: 1,
      variantId: "0199c2d0-0000-7000-8000-0000000000b4",
    },
  ],
  occurredAt: "2026-09-03T12:00:00.000Z",
  payment: {
    anticipationRequested: false,
    installmentPlan: null,
    installments: null,
    method: "pix",
  },
  recordedAt: "2026-09-03T12:00:05.000Z",
};

function refusalCause(parse: () => unknown): unknown {
  try {
    parse();
  } catch (error) {
    expect(error).toBeInstanceOf(InvalidSyncPayloadError);
    return (error as InvalidSyncPayloadError).cause;
  }
}

describe("sale.confirm handler: what reaches the confirmation", () => {
  it("confirms every line and adjustment under the command ID, and answers the total the server computed", async () => {
    const confirmSale = vi.fn(() =>
      Promise.resolve({
        sale: {
          confirmedAt: new Date("2026-09-03T13:00:00.000Z"),
          id: "sale-7",
        },
        totals: { totalDue: "66.20" },
      })
    );
    const handler = createSaleConfirmHandler({
      confirmSale: confirmSale as never,
    });
    const result = await handler.execute(
      {} as never,
      identity,
      handler.parse(sale),
      { baseVersion: null, commandId, requestId: "req-1" }
    );
    expect(confirmSale).toHaveBeenCalledWith(
      {},
      { ...identity, capability: "sale:create" },
      {
        ...sale,
        commandId,
        commandVersion: 1,
        paymentProfile: null,
        requestId: commandId,
      }
    );
    expect(result).toEqual({
      confirmedAt: "2026-09-03T13:00:00.000Z",
      saleId: "sale-7",
      totalDue: "66.20",
    });
  });
});

describe("sale.confirm handler: refusals that must not be retried", () => {
  it("refuses installments on a method that has none as an invalid payload", () => {
    const handler = createSaleConfirmHandler();
    expect(
      refusalCause(() =>
        handler.parse({
          ...sale,
          payment: { ...sale.payment, installments: 2 },
        })
      )
    ).toBeInstanceOf(InvalidSalePaymentError);
    expect(handler.classify(new InvalidSalePaymentError())).toBe(
      "invalid_payload"
    );
  });

  it("refuses amounts past what money can hold as an invalid payload", () => {
    const handler = createSaleConfirmHandler();
    const huge = "999999999999999999.99";
    expect(
      refusalCause(() =>
        handler.parse({
          ...sale,
          adjustments: [],
          items: [
            {
              ...item,
              chargedUnitPrice: huge,
              listedUnitPrice: huge,
              quantity: 1000,
            },
          ],
        })
      )
    ).toBeInstanceOf(SaleAdjustmentLimitError);
    expect(handler.classify(new SaleAdjustmentLimitError())).toBe(
      "invalid_payload"
    );
  });

  it("names a sale the server cannot snapshot as an invalid payload", () => {
    const handler = createSaleConfirmHandler();
    expect(handler.classify(new InvalidSaleSnapshotError())).toBe(
      "invalid_payload"
    );
  });
});
