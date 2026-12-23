import type { PushCommandReadModel } from "@polaris/contracts";
import type { confirmSale } from "@polaris/db/sale-repository";
import type { runSyncCommand } from "@polaris/db/sync-command-repository";
import { MoneyLimitError } from "@polaris/domain/money/money";
import { normalizeConfirmSaleCommand } from "@polaris/domain/sales/confirm-sale";
import { beforeEach, describe, expect, it, vi } from "vitest";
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

vi.mock("@polaris/domain/sales/confirm-sale", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@polaris/domain/sales/confirm-sale")>();
  return {
    ...actual,
    normalizeConfirmSaleCommand: vi.fn(actual.normalizeConfirmSaleCommand),
  };
});

const serverNow = new Date("2026-10-14T13:00:00.000Z");
const maxAmount = "999999999999999999.99";

const pix = {
  anticipationRequested: false,
  installmentPlan: null,
  installments: null,
  method: "pix",
};
const item = {
  chargedUnitPrice: "19.90",
  listedUnitPrice: "20.00",
  quantity: 2,
  variantId: "0199c2d0-0000-7000-8000-0000000000b2",
};
const sale = {
  adjustments: [],
  items: [item],
  occurredAt: "2026-10-14T12:00:00.000Z",
  payment: pix,
  recordedAt: "2026-10-14T12:00:05.000Z",
};
const { payment: _payment, ...saleWithoutPayment } = sale;

const part = (amount: string) => ({ ...pix, amount, paymentProfile: null });
const atTheLimit = {
  ...item,
  chargedUnitPrice: maxAmount,
  listedUnitPrice: maxAmount,
  quantity: 1,
};
const splitSale = (...amounts: string[]) => ({
  ...saleWithoutPayment,
  items: [atTheLimit],
  payments: amounts.map(part),
});
const absurdSale = splitSale(maxAmount, maxAmount);

const repository = vi.fn<typeof confirmSale>(() =>
  Promise.resolve({
    sale: { confirmedAt: serverNow, id: "sale-1" },
    totals: { totalDue: "39.80" },
  } as Awaited<ReturnType<typeof confirmSale>>)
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
  repository.mockClear();
});

describe("sale.confirm handler: amounts past the money limit", () => {
  it("refuses the split sale on its own, after confirming the one ahead of it", async () => {
    const results = await push([
      await saleCommand(1, sale),
      await saleCommand(2, absurdSale),
      await saleCommand(3, sale),
    ]);

    expect(results).toMatchObject([
      { code: null, commandId: uuid(1), status: "accepted" },
      { code: "invalid_payload", commandId: uuid(2), status: "rejected" },
      // the queue never passes a refused command (ADR 0033)
      { code: null, commandId: uuid(3), status: "not_processed" },
    ]);
    expect(repository).toHaveBeenCalledOnce();
  });

  it("refuses parts that pass the limit by one centavo", async () => {
    const results = await push([
      await saleCommand(1, splitSale(maxAmount, "0.01")),
    ]);

    expect(results).toMatchObject([
      { code: "invalid_payload", status: "rejected" },
    ]);
    expect(repository).not.toHaveBeenCalled();
  });

  it.each([
    ["in two parts", splitSale("999999999999999999.98", "0.01")],
    ["in one payment", { ...sale, items: [atTheLimit] }],
  ])("still confirms the largest sale, paid %s", async (_label, payload) => {
    const results = await push([await saleCommand(1, payload)]);

    expect(results).toMatchObject([{ status: "accepted" }]);
    expect(repository).toHaveBeenCalledOnce();
  });

  // a fee on a total near the limit only overflows once the repository has the profile
  it("refuses the sale whose amounts pass the limit when it is confirmed", async () => {
    repository.mockRejectedValueOnce(new MoneyLimitError());

    const results = await push([await saleCommand(1, sale)]);

    expect(results).toMatchObject([
      { code: "invalid_payload", status: "rejected" },
    ]);
  });

  it("lets an unexpected error of the repository fail the push", async () => {
    repository.mockRejectedValueOnce(new Error("connection_lost"));

    await expect(push([await saleCommand(1, sale)])).rejects.toThrow(
      "connection_lost"
    );
  });

  it("lets an unexpected error of the validation fail the push", async () => {
    vi.mocked(normalizeConfirmSaleCommand).mockImplementationOnce(() => {
      throw new TypeError("defect_in_validation");
    });

    await expect(push([await saleCommand(1, sale)])).rejects.toThrow(
      "defect_in_validation"
    );
    expect(repository).not.toHaveBeenCalled();
  });
});
