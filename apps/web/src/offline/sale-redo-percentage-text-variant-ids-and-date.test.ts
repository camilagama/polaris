import type { InventoryBalanceEntryReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import type { OutboxCommand } from "./outbox/command";
import { buildRedoDraft, variantIdsOf } from "./sale-redo";

const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;
const MUG = uuid(10);
const SHIRT = uuid(11);

let ids = 0;
const createId = () => {
  ids += 1;
  return uuid(1000 + ids);
};

const entry = (variantId: string): InventoryBalanceEntryReadModel => ({
  isDefaultVariant: true,
  listPrice: "35.00",
  movingAverageCost: null,
  productId: uuid(20),
  productName: "Caneca",
  productStatus: "active",
  quantity: 10,
  sku: null,
  updatedAt: null,
  values: [],
  variantId,
  version: 1,
});

const line = (variantId: string) => ({
  chargedUnitPrice: "35.00",
  listedUnitPrice: "40.00",
  quantity: 1,
  variantId,
});

const sale = (payload: Record<string, unknown> = {}): OutboxCommand => ({
  attempts: 1,
  baseVersion: null,
  commandId: uuid(500),
  createdAt: "2026-11-02T10:00:00.000Z",
  deviceId: uuid(1),
  lastAttemptAt: null,
  lease: "lease",
  organizationId: uuid(2),
  payload: {
    adjustments: [],
    items: [line(MUG)],
    occurredAt: "2026-11-02T10:00:00.000Z",
    payment: {
      anticipationRequested: false,
      installmentPlan: null,
      installments: null,
      method: "cash",
    },
    recordedAt: "2026-11-02T10:00:00.000Z",
    ...payload,
  },
  rejection: { at: "2026-11-02T11:00:00.000Z", code: "authorization_revoked" },
  seq: 1,
  status: "rejected",
  type: "sale.confirm",
});

describe("the refused sale brought back to Vender", () => {
  it("writes a percentage with a decimal point the way the field shows it, with a comma", () => {
    const result = buildRedoDraft(
      sale({
        adjustments: [
          {
            kind: "discount",
            value: { percentage: "12.5", type: "percentage" },
          },
        ],
      }),
      [entry(MUG)],
      createId
    );

    expect(result.kind).toBe("ready");
    expect(result.kind === "ready" && result.form.adjustments[0]).toMatchObject(
      { value: "12,5", valueType: "percentage" }
    );
  });

  it("leaves the date and time empty: the new sale is made now", () => {
    const result = buildRedoDraft(sale(), [entry(MUG)], createId);

    expect(result.kind).toBe("ready");
    expect(result.kind === "ready" && result.form.occurredAtLocal).toBe("");
  });
});

describe("the variants read before the form is filled", () => {
  it("names a variant sold on two lines once", () => {
    const command = sale({ items: [line(MUG), line(SHIRT), line(MUG)] });

    expect(variantIdsOf(command)).toEqual([MUG, SHIRT]);
  });
});
