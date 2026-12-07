import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import type { OutboxCommand } from "./outbox/command";
import { buildRedoDraft } from "./sale-redo";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const MUG = uuid(10);

let ids = 0;
const createId = () => {
  ids += 1;
  return uuid(2000 + ids);
};

const entry = (quantity: number): InventoryBalanceEntryReadModel => ({
  isDefaultVariant: true,
  listPrice: "35.00",
  movingAverageCost: null,
  productId: uuid(20),
  productName: "Caneca",
  productStatus: "active",
  quantity,
  sku: null,
  updatedAt: null,
  values: [],
  variantId: MUG,
  version: 1,
});

const line = (quantity: number) => ({
  chargedUnitPrice: "35.00",
  listedUnitPrice: "35.00",
  quantity,
  variantId: MUG,
});

const cash = {
  anticipationRequested: false,
  installmentPlan: null,
  installments: null,
  method: "cash",
};

function refused(payload: Record<string, unknown>): OutboxCommand {
  return {
    attempts: 1,
    baseVersion: null,
    commandId: uuid(600),
    createdAt: "2026-11-02T10:00:00.000Z",
    deviceId: uuid(1),
    lastAttemptAt: null,
    lease: "lease",
    organizationId: uuid(2),
    payload: {
      adjustments: [],
      occurredAt: "2026-11-02T10:00:00.000Z",
      recordedAt: "2026-11-02T10:00:00.000Z",
      ...payload,
    } as unknown as OutboxCommand["payload"],
    rejection: {
      at: "2026-11-02T11:00:00.000Z",
      code: "authorization_revoked",
    },
    seq: 1,
    status: "rejected",
    type: "sale.confirm",
  };
}

describe("a refused sale against a stock that covers it exactly", () => {
  it("fills the form when one line asks for exactly the units in stock", () => {
    const result = buildRedoDraft(
      refused({ items: [line(3)], payment: cash }),
      [entry(3)],
      createId
    );
    expect(result.kind).toBe("ready");
  });

  it("fills the form when two lines of one variant add up to exactly the units in stock", () => {
    const result = buildRedoDraft(
      refused({ items: [line(2), line(2)], payment: cash }),
      [entry(4)],
      createId
    );
    expect(result.kind).toBe("ready");
    if (result.kind === "ready") {
      expect(result.form.items.map((item) => item.quantity)).toEqual([
        "2",
        "2",
      ]);
    }
  });
});

describe("a refused sale paid in parts with a single part", () => {
  it("is unreadable, never a form with a missing second part", () => {
    expect(
      buildRedoDraft(
        refused({
          items: [line(1)],
          payments: [
            {
              amount: "35.00",
              anticipationRequested: false,
              installmentPlan: null,
              installments: null,
              method: "pix",
              paymentProfile: null,
            },
          ],
        }),
        [entry(5)],
        createId
      )
    ).toEqual({ kind: "unreadable" });
  });
});
