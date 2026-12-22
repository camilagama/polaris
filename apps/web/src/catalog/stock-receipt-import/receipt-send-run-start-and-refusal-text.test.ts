import { describe, expect, it, vi } from "vitest";
import { createReceiptRun, sendReceipts } from "./receipt-send";
import { ready, rpcError } from "./receipt-send-test-helpers";

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const ORGANIZATION = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const TODAY = "2026-12-19";

describe("a run that was just created", () => {
  it("starts clean: nothing sent, no pause, no slowing of the pace", () => {
    const run = createReceiptRun(
      [{ ...ready(1), commandId: "0199c2d0-0000-7000-a000-000000000001" }],
      TODAY,
      () => "import-1"
    );
    expect(run).toMatchObject({
      importId: "import-1",
      lastSentAt: null,
      nextIndex: 0,
      regime: {
        cutsAtCeiling: 0,
        lastPauseAtCeiling: false,
        pauses: 0,
        sendAfterCeiling: false,
        slowFor: 0,
      },
    });
    expect(run.results.size).toBe(0);
    expect(run.skipped.size).toBe(0);
    expect(run.attempted.size).toBe(0);
  });
});

describe("the words of a refusal of a row", () => {
  it("are those of an entry, not those of the change of the cost", async () => {
    const row = {
      commandId: "0199c2d0-0000-7000-a000-000000000001",
      occurredOn: TODAY,
      productName: "Produto 1",
      quantity: 3,
      rowNumber: 2,
      unitCost: "10.00",
      variantId: ready(1).variantId,
    };
    const { results } = await sendReceipts(
      { importId: "i", organizationId: ORGANIZATION, rows: [row] },
      {
        receive: () =>
          Promise.reject(
            rpcError("CONFLICT", { reason: "inventory_version_conflict" })
          ),
      }
    );
    const [only] = results;
    expect(only?.status).toBe("refused");
    expect(only?.code).toBe("inventory_version_conflict");
    expect(only?.message).toBe(
      "O saldo mudou depois que você abriu a contagem. Atualizamos o saldo: revise a quantidade contada e confirme de novo."
    );
  });
});
