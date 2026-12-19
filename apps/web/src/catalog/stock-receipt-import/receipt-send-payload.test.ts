import { describe, expect, it, vi } from "vitest";
import { type ImportSendDependencies, runImport } from "../product-import-send";
import type { ReceiptReadyRow } from "./receipt-rows";
import {
  createReceiptRun,
  type ReceiptRun,
  type ReceiptSendResult,
  type ReceiptSendRow,
  sendReceipts,
  summarizeReceipts,
  withCommandIds,
} from "./receipt-send";

vi.mock("../../lib/orpc", () => ({
  orpcClient: { inventory: { receiveStock: vi.fn() } },
}));

const ORGANIZATION = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const TODAY = "2026-12-19";
const NEXT_DAY = "2026-12-20";
const FILE_HASH = "a".repeat(64);

function ready(
  index: number,
  quantity = 3,
  unitCost = "12.50"
): ReceiptReadyRow {
  const id = String(index).padStart(12, "0");
  return {
    balanceAfter: 5 + quantity,
    balanceBefore: 5,
    productId: `0199c2d0-0000-7000-8000-${id}`,
    productName: `Produto ${index}`,
    quantity,
    rowNumber: index + 1,
    source: {
      name: `Produto ${index}`,
      quantity: String(quantity),
      unitCost,
    },
    unitCost,
    variantId: `0199c2d0-0000-7000-9000-${id}`,
  };
}

const rpcError = (code: string): Error & { code: string } =>
  Object.assign(new Error(code), { code, defined: false });

type Receive = NonNullable<
  NonNullable<Parameters<typeof sendReceipts>[1]>["receive"]
>;
type ReceiveInput = Parameters<Receive>[0];

function recordingServer(answers: Array<Error | "ok"> = []) {
  const calls: ReceiveInput[] = [];
  const pending = [...answers];
  const receive: Receive = (input) => {
    calls.push(input);
    const answer = pending.shift() ?? "ok";
    return answer === "ok"
      ? Promise.resolve({ replayed: false })
      : Promise.reject(answer);
  };
  return { calls, receive };
}

async function planned(rows: readonly ReceiptReadyRow[], today = TODAY) {
  return await withCommandIds({
    fileHash: FILE_HASH,
    organizationId: ORGANIZATION,
    rows,
    today,
  });
}

function engine(
  receive: Receive,
  run: ReceiptRun
): ImportSendDependencies<ReceiptSendRow, ReceiptSendResult> {
  return {
    now: () => 0,
    organizationId: ORGANIZATION,
    retryAfterMs: () => null,
    send: (input) => sendReceipts(input, { attempted: run.attempted, receive }),
    wait: () => Promise.resolve(),
  };
}

describe("what the entry sends to the server", () => {
  it("sends, for each row, the command, the day, the store, the quantity and the cost of the file", async () => {
    const rows = await planned([ready(1, 3, "12.50"), ready(2, 7, "0.99")]);
    const run = createReceiptRun(rows, TODAY);
    const server = recordingServer();

    expect(await runImport(run, engine(server.receive, run))).toEqual({
      kind: "done",
    });

    expect(server.calls).toEqual([
      {
        commandId: rows[0]?.commandId,
        commandVersion: 1,
        occurredOn: TODAY,
        organizationId: ORGANIZATION,
        quantity: 3,
        unitCost: "12.50",
        variantId: rows[0]?.variantId,
      },
      {
        commandId: rows[1]?.commandId,
        commandVersion: 1,
        occurredOn: TODAY,
        organizationId: ORGANIZATION,
        quantity: 7,
        unitCost: "0.99",
        variantId: rows[1]?.variantId,
      },
    ]);
  });
});

describe("the ids of the plan on another day", () => {
  it("gives other ids to the same file the next day of the store", async () => {
    const rows = [ready(1), ready(2)];
    const today = await planned(rows, TODAY);
    const nextDay = await planned(rows, NEXT_DAY);
    expect(nextDay.map((row) => row.commandId)).not.toEqual(
      today.map((row) => row.commandId)
    );
    for (const row of nextDay) {
      expect(today.map((other) => other.commandId)).not.toContain(
        row.commandId
      );
    }
  });
});

describe("a variant that is not there any more", () => {
  it("takes NOT_FOUND as a refusal of that row and goes on to the next", async () => {
    const rows = await planned([ready(1), ready(2)]);
    const run = createReceiptRun(rows, TODAY);
    const server = recordingServer([rpcError("NOT_FOUND")]);

    expect(await runImport(run, engine(server.receive, run))).toEqual({
      kind: "done",
    });

    expect(run.results.get(2)).toMatchObject({
      code: "NOT_FOUND",
      rowNumber: 2,
      status: "refused",
    });
    expect(run.results.get(2)?.message).toBeTruthy();
    expect(run.results.get(3)?.status).toBe("received");
    expect(server.calls).toHaveLength(2);
    expect(summarizeReceipts(run)).toEqual({
      entered: 1,
      failed: 1,
      pending: 0,
      repeated: 0,
    });
  });
});

describe("the run of the rows", () => {
  it("keeps the name of the product of each row, for the line the lojista is told about", async () => {
    const run = createReceiptRun(await planned([ready(1), ready(2)]), TODAY);
    expect(run.rows.map((row) => [row.rowNumber, row.productName])).toEqual([
      [2, "Produto 1"],
      [3, "Produto 2"],
    ]);
  });
});
