import type { PushCommandReadModel } from "@polaris/contracts";
import { confirmSale } from "@polaris/db/sale-repository";
import type { runSyncCommand } from "@polaris/db/sync-command-repository";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pushCommands } from "../push";
import {
  command,
  hashKeys,
  keys,
  lease,
  uuid,
  withTenant,
} from "../push-test-doubles";
import { createSaleConfirmHandler } from "./sale-confirm";

const serverNow = new Date("2026-10-14T13:00:00.000Z");
const normalSaleNumber = 2;

const sale = {
  adjustments: [],
  items: [
    {
      chargedUnitPrice: "19.90",
      listedUnitPrice: "20.00",
      quantity: 2,
      variantId: "0199c2d0-0000-7000-8000-0000000000b2",
    },
  ],
  occurredAt: "2026-10-14T12:00:00.000Z",
  payment: {
    anticipationRequested: false,
    installmentPlan: null,
    installments: null,
    method: "pix",
  },
  recordedAt: "2026-10-14T12:00:05.000Z",
};
const { payment: _payment, ...saleWithoutPayment } = sale;
const farFuture = { ...sale, occurredAt: "2200-06-15T12:00:00.000Z" };

/**
 * The repository refuses a sale dated ahead before it touches the database, so
 * it runs for real here; only the normal sale, which would need PostgreSQL, is
 * answered by a stand-in.
 */
const repository = vi.fn<typeof confirmSale>((transaction, identity, input) =>
  input.commandId === uuid(normalSaleNumber)
    ? Promise.resolve({
        sale: { confirmedAt: serverNow, id: "sale-2" },
        totals: { totalDue: "39.80" },
      } as Awaited<ReturnType<typeof confirmSale>>)
    : confirmSale(transaction, identity, input)
);

/** The database frame as far as the outcome goes: a stored refusal is the handler's classification. */
const frame: typeof runSyncCommand = async (
  transaction,
  _identity,
  input,
  execute,
  classify
) => {
  const refused = (code: string) => ({
    code,
    replayed: false,
    result: null,
    status: "rejected" as const,
  });
  if (input.precheckFailure) {
    return refused(input.precheckFailure);
  }
  try {
    const result = await execute(transaction);
    return { code: null, replayed: false, result, status: "accepted" };
  } catch (error) {
    const code = classify(error);
    if (code === null) {
      throw error;
    }
    return refused(code);
  }
};

async function saleCommand(
  n: number,
  payload: PushCommandReadModel["payload"]
): Promise<PushCommandReadModel> {
  return await command(n, {
    lease: await lease(["sale:create"]),
    payload,
    type: "sale.confirm",
  });
}

function push(commands: PushCommandReadModel[]) {
  return pushCommands(commands, {
    handlers: [createSaleConfirmHandler({ confirmSale: repository })],
    hashKeys,
    keys,
    now: () => serverNow,
    runSyncCommand: frame,
    withTenant,
  });
}

beforeEach(() => {
  vi.useFakeTimers({ now: serverNow, toFake: ["Date"] });
  repository.mockClear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sale.confirm handler: a sale dated in the year 2200", () => {
  it("is refused on its own, and the push answers for the sale behind it", async () => {
    const normal = await saleCommand(normalSaleNumber, sale);

    const results = await push([await saleCommand(1, farFuture), normal]);

    expect(results).toMatchObject([
      { code: "sale_occurred_in_future", status: "rejected" },
      // the queue never passes a refused command (ADR 0033)
      { code: null, status: "not_processed" },
    ]);
    expect(await push([normal])).toMatchObject([{ status: "accepted" }]);
  });

  it("lets the sale ahead of it in the same push be confirmed", async () => {
    const results = await push([
      await saleCommand(normalSaleNumber, sale),
      await saleCommand(1, farFuture),
    ]);

    expect(results).toMatchObject([
      { status: "accepted" },
      { code: "sale_occurred_in_future", status: "rejected" },
    ]);
  });

  it.each([
    "2199-12-31T23:59:59.999Z",
    "2200-01-01T00:00:00.000Z",
    "2200-01-01T00:06:00.000Z",
    "2200-12-31T23:59:59.999Z",
  ])(
    "is refused as dated ahead by the server clock: %s",
    async (occurredAt) => {
      const results = await push([
        await saleCommand(1, { ...sale, occurredAt, recordedAt: occurredAt }),
      ]);

      expect(results).toMatchObject([
        { code: "sale_occurred_in_future", status: "rejected" },
      ]);
      expect(repository).toHaveBeenCalledOnce();
    }
  );

  it("leaves the year 2201 refused as an invalid payload", async () => {
    const results = await push([
      await saleCommand(1, {
        ...sale,
        occurredAt: "2201-01-01T00:00:00.000Z",
      }),
    ]);

    expect(results).toMatchObject([
      { code: "invalid_payload", status: "rejected" },
    ]);
    expect(repository).not.toHaveBeenCalled();
  });

  it.each([
    ["an unknown field", { ...farFuture, extra: true }],
    [
      "a discount above the subtotal",
      {
        ...farFuture,
        adjustments: [
          { kind: "discount", value: { amount: "999.00", type: "fixed" } },
        ],
      },
    ],
    [
      "a recording time outside the technical bound",
      { ...farFuture, recordedAt: "2201-01-01T00:00:00.000Z" },
    ],
    [
      "a pix in instalments",
      { ...farFuture, payment: { ...sale.payment, installments: 3 } },
    ],
  ])("is still an invalid payload with %s", async (_label, payload) => {
    const results = await push([await saleCommand(1, payload)]);

    expect(results).toMatchObject([
      { code: "invalid_payload", status: "rejected" },
    ]);
    expect(repository).not.toHaveBeenCalled();
  });

  it("is refused for its date when its parts do not add up either", async () => {
    const results = await push([
      await saleCommand(1, {
        ...saleWithoutPayment,
        occurredAt: farFuture.occurredAt,
        payments: [{ ...sale.payment, amount: "1.00", paymentProfile: null }],
      }),
    ]);

    expect(results).toMatchObject([
      { code: "sale_occurred_in_future", status: "rejected" },
    ]);
  });
});
