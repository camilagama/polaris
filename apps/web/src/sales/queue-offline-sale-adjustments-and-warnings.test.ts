import { buildOfflineLeaseClaims } from "@polaris/domain/offline/offline-lease";
import { describe, expect, it } from "vitest";
import { signOfflineLease } from "../lib/offline-lease-token";
import { MemoryOutboxStorage } from "../offline/outbox/memory-storage";
import { Outbox } from "../offline/outbox/outbox";
import type { RuntimeContext } from "../offline/runtime/offline-runtime";
import { FakeWriter } from "../offline/test-support";
import { queueOfflineSale } from "./queue-offline-sale";
import type { PreparedConfirmation } from "./sale-form-model";

const key = { id: "k1", secret: "s".repeat(40) };
const organizationId = "org-1";
const deviceId = "0199c2d0-0000-7000-8000-0000000000d1";
const productId = "0199c2d0-0000-7000-8000-0000000000f1";
const shirt = "0199c2d0-0000-7000-8000-0000000000b1";
const hat = "0199c2d0-0000-7000-8000-0000000000b2";
const now = new Date("2026-10-14T12:30:00.000Z");
const HOUR = 3_600_000;
const uuid = (n: number) =>
  `0199c2d0-0000-7000-8000-${n.toString(16).padStart(12, "0")}`;

async function setup() {
  const lease = await signOfflineLease(
    buildOfflineLeaseClaims({
      capabilities: ["sale:create"],
      deviceId,
      epoch: 0,
      expiresAt: new Date(now.getTime() + 24 * HOUR),
      grantId: uuid(900),
      issuedAt: new Date(now.getTime() - HOUR),
      organizationId,
      userId: "user-1",
    }),
    key
  );
  const outbox = new Outbox({
    deviceId,
    now: () => now,
    organizationId,
    storage: new MemoryOutboxStorage(),
    userId: "user-1",
  });
  const writer = new FakeWriter();
  await writer.upsert(
    "variants",
    [shirt, hat].map((id) => ({
      id,
      isDefault: true,
      listPrice: "50.00",
      position: null,
      productId,
      sku: null,
      values: [],
    }))
  );
  await writer.upsert(
    "inventory",
    [shirt, hat].map((variantId) => ({
      productId,
      quantity: 1,
      updatedAt: now.toISOString(),
      variantId,
      version: 1,
    }))
  );
  const stores: RuntimeContext = {
    deviceId,
    lease,
    organizationId,
    outbox,
    writer,
  };
  return { outbox, stores };
}

type Request = Extract<PreparedConfirmation, { ok: true }>["request"];

function request(overrides: Partial<Request> = {}): Request {
  return {
    adjustments: [],
    commandId: uuid(101),
    commandVersion: 1,
    items: [
      {
        chargedUnitPrice: "50.00",
        listedUnitPrice: "50.00",
        quantity: 1,
        variantId: shirt,
      },
    ],
    occurredAt: now.toISOString(),
    organizationId,
    payment: {
      anticipationRequested: false,
      installmentPlan: null,
      installments: null,
      method: "pix",
    },
    paymentProfile: null,
    recordedAt: now.toISOString(),
    ...overrides,
  };
}

describe("queueing a sale with adjustments on the device", () => {
  it("keeps the discount and the freight the person chose and owes the total they make", async () => {
    const { outbox, stores } = await setup();
    const view = await queueOfflineSale({
      labels: new Map(),
      request: request({
        adjustments: [
          { kind: "discount", value: { amount: "5.00", type: "fixed" } },
          { kind: "freight", value: { amount: "12.50", type: "fixed" } },
        ],
      }),
      stores,
    });

    expect(view.totalDue).toContain("57,50");
    const payload = (await outbox.snapshot()).commands[0]?.payload as {
      adjustments: { kind: string }[];
    };
    expect(payload.adjustments.map((item) => item.kind)).toEqual([
      "discount",
      "freight",
    ]);
  });
});

describe("the stock warnings of a sale queued on the device", () => {
  it("names a line whose product text is not known as Item", async () => {
    const { stores } = await setup();
    const view = await queueOfflineSale({
      labels: new Map(),
      request: request({
        items: [
          {
            chargedUnitPrice: "50.00",
            listedUnitPrice: "50.00",
            quantity: 3,
            variantId: shirt,
          },
        ],
      }),
      stores,
    });
    expect(view.stockWarnings).toEqual([
      "Item: o aparelho mostra 1 em estoque e a venda tem 3.",
    ]);
  });

  it("warns about every short line, in the order of the lines", async () => {
    const { stores } = await setup();
    const view = await queueOfflineSale({
      labels: new Map([
        [shirt, "Camiseta"],
        [hat, "Boné"],
      ]),
      request: request({
        items: [
          {
            chargedUnitPrice: "50.00",
            listedUnitPrice: "50.00",
            quantity: 2,
            variantId: shirt,
          },
          {
            chargedUnitPrice: "50.00",
            listedUnitPrice: "50.00",
            quantity: 4,
            variantId: hat,
          },
        ],
      }),
      stores,
    });
    expect(view.stockWarnings).toEqual([
      "Camiseta: o aparelho mostra 1 em estoque e a venda tem 2.",
      "Boné: o aparelho mostra 1 em estoque e a venda tem 4.",
    ]);
  });
});
