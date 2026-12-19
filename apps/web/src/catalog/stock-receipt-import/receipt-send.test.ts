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
const FILE_HASH = "a".repeat(64);

function ready(index: number, quantity = 3): ReceiptReadyRow {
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
      unitCost: "10,00",
    },
    unitCost: "10.00",
    variantId: `0199c2d0-0000-7000-9000-${id}`,
  };
}

function plan(rows: readonly ReceiptReadyRow[], fileHash = FILE_HASH) {
  return withCommandIds({
    fileHash,
    organizationId: ORGANIZATION,
    rows,
    today: TODAY,
  });
}

const rpcError = (
  code: string,
  data?: { reason: string }
): Error & { code: string } =>
  Object.assign(new Error(code), {
    code,
    defined: false,
    ...(data ? { data } : {}),
  });

type ReceiveInput = Parameters<
  NonNullable<NonNullable<Parameters<typeof sendReceipts>[1]>["receive"]>
>[0];

/**
 * The server of the entries as the contract describes it: the balance moves once per `commandId`, and the same command
 * again answers `replayed` without moving it. A script of faults says what each call does before or after it is applied.
 */
function fakeServer(script: Array<"lose_answer" | "ok" | ReceiptFault> = []): {
  applied: Map<string, ReceiveInput>;
  balance: (variantId: string) => number;
  calls: ReceiveInput[];
  receive: (input: ReceiveInput) => Promise<{ replayed: boolean }>;
} {
  const applied = new Map<string, ReceiveInput>();
  const stock = new Map<string, number>();
  const calls: ReceiveInput[] = [];
  const pending = [...script];
  return {
    applied,
    balance: (variantId) => stock.get(variantId) ?? 5,
    calls,
    receive: (input) => {
      calls.push(input);
      const step = pending.shift() ?? "ok";
      if (typeof step === "object") {
        return Promise.reject(step.error);
      }
      const replayed = applied.has(input.commandId);
      if (!replayed) {
        applied.set(input.commandId, input);
        stock.set(
          input.variantId,
          (stock.get(input.variantId) ?? 5) + input.quantity
        );
      }
      if (step === "lose_answer") {
        return Promise.reject(new Error("the connection dropped"));
      }
      return Promise.resolve({ replayed });
    },
  };
}

interface ReceiptFault {
  error: Error;
}

function engine(server: ReturnType<typeof fakeServer>, run: ReceiptRun) {
  const waits: number[] = [];
  const dependencies: ImportSendDependencies<
    ReceiptSendRow,
    ReceiptSendResult
  > = {
    now: () => 0,
    organizationId: ORGANIZATION,
    retryAfterMs: () => null,
    send: (input) =>
      sendReceipts(input, {
        attempted: run.attempted,
        receive: server.receive,
      }),
    wait: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
  return { dependencies, waits };
}

describe("the ids of the plan", () => {
  it("gives the same ids to the same file on the same day, and other ids to another file", async () => {
    const rows = [ready(1), ready(2)];
    const first = await plan(rows);
    const again = await plan(rows);
    const other = await plan(rows, "b".repeat(64));
    expect(again.map((row) => row.commandId)).toEqual(
      first.map((row) => row.commandId)
    );
    expect(other.map((row) => row.commandId)).not.toContain(
      first[0]?.commandId
    );
    expect(new Set(first.map((row) => row.commandId)).size).toBe(2);
  });

  it("is born once: a run carries the ids of the plan and dates the entry with the day of the plan", async () => {
    const planned = await plan([ready(1)]);
    const newId = vi.fn(() => "0199c2d0-0000-7000-8000-00000000f00d");
    const run = createReceiptRun(planned, TODAY, newId);
    expect(run.rows).toEqual([
      expect.objectContaining({
        commandId: planned[0]?.commandId,
        occurredOn: TODAY,
        quantity: 3,
        unitCost: "10.00",
        variantId: planned[0]?.variantId,
      }),
    ]);
    expect(newId).toHaveBeenCalledTimes(1);
  });
});

describe("a row whose answer is lost", () => {
  it("goes again with the same commandId and the balance adds once", async () => {
    const planned = await plan([ready(1)]);
    const run = createReceiptRun(planned, TODAY);
    const server = fakeServer(["lose_answer"]);
    const { dependencies } = engine(server, run);

    const stop = await runImport(run, dependencies);

    expect(stop).toEqual({ kind: "done" });
    expect(server.calls.map((call) => call.commandId)).toEqual([
      planned[0]?.commandId,
      planned[0]?.commandId,
    ]);
    expect(server.balance(planned[0]?.variantId ?? "")).toBe(8);
    expect(run.results.get(2)).toEqual({ rowNumber: 2, status: "received" });
    expect(summarizeReceipts(run)).toEqual({
      entered: 1,
      failed: 0,
      pending: 0,
      repeated: 0,
    });
  });

  it("goes with the same id when the run stops and is continued", async () => {
    const planned = await plan([ready(1), ready(2)]);
    const run = createReceiptRun(planned, TODAY);
    const server = fakeServer(["lose_answer", "lose_answer", "lose_answer"]);
    const { dependencies } = engine(server, run);

    const stopped = await runImport(run, dependencies);
    expect(stopped.kind).toBe("interrupted");
    expect(run.nextIndex).toBe(0);
    expect(await runImport(run, dependencies)).toEqual({ kind: "done" });

    const firstId = planned[0]?.commandId;
    expect(
      server.calls.filter((call) => call.commandId === firstId)
    ).toHaveLength(4);
    expect(server.applied.size).toBe(2);
    expect(server.balance(planned[0]?.variantId ?? "")).toBe(8);
    expect(server.balance(planned[1]?.variantId ?? "")).toBe(8);
  });
});

describe("the same file on the same day", () => {
  it("answers repeated for every row of the second send and the balance does not move", async () => {
    const server = fakeServer();
    const rows = [ready(1), ready(2), ready(3)];
    const first = createReceiptRun(await plan(rows), TODAY);
    await runImport(first, engine(server, first).dependencies);
    const second = createReceiptRun(await plan(rows), TODAY);
    await runImport(second, engine(server, second).dependencies);

    expect(summarizeReceipts(first)).toMatchObject({ entered: 3, repeated: 0 });
    expect(summarizeReceipts(second)).toMatchObject({
      entered: 0,
      repeated: 3,
    });
    expect(server.applied.size).toBe(3);
    for (const row of rows) {
      expect(server.balance(row.variantId)).toBe(8);
    }
  });

  it("gives new ids, and so a new entry, to a file with another line changed", async () => {
    const server = fakeServer();
    const first = createReceiptRun(await plan([ready(1), ready(2)]), TODAY);
    await runImport(first, engine(server, first).dependencies);
    const changed = createReceiptRun(
      await plan([ready(1), ready(2, 9)], "c".repeat(64)),
      TODAY
    );
    await runImport(changed, engine(server, changed).dependencies);

    expect(summarizeReceipts(changed).entered).toBe(2);
    expect(server.balance(ready(1).variantId)).toBe(11);
  });
});

describe("what the server answers", () => {
  async function runOne(error: Error) {
    const planned = await plan([ready(1), ready(2)]);
    const run = createReceiptRun(planned, TODAY);
    const server = fakeServer([{ error }]);
    const stop = await runImport(run, engine(server, run).dependencies);
    return { run, server, stop };
  }

  it("takes a refusal of the row as its answer and goes on to the next", async () => {
    const { run, server, stop } = await runOne(
      rpcError("BAD_REQUEST", { reason: "inventory_cost_unavailable" })
    );
    expect(stop).toEqual({ kind: "done" });
    expect(run.results.get(2)).toMatchObject({
      code: "inventory_cost_unavailable",
      rowNumber: 2,
      status: "refused",
    });
    expect(run.results.get(2)?.message).toBeTruthy();
    expect(run.results.get(3)?.status).toBe("received");
    expect(server.applied.size).toBe(1);
    expect(summarizeReceipts(run)).toMatchObject({ entered: 1, failed: 1 });
  });

  it("takes a CONFLICT of the same command with other content as a refusal of the row", async () => {
    const { run } = await runOne(rpcError("CONFLICT"));
    expect(run.results.get(2)).toMatchObject({
      code: "CONFLICT",
      status: "refused",
    });
  });

  it.each(["FORBIDDEN", "UNAUTHORIZED"])(
    "stops the whole run on %s: it is not of the row",
    async (code) => {
      const { run, stop } = await runOne(rpcError(code));
      expect(stop.kind).toBe("refused");
      expect(run.results.size).toBe(0);
    }
  );

  it("never takes an answer that may not have come as a refusal", async () => {
    const send = (error: Error) =>
      sendReceipts(
        {
          importId: "i",
          organizationId: ORGANIZATION,
          rows: [
            {
              commandId: "0199c2d0-0000-7000-8000-0000000000aa",
              occurredOn: TODAY,
              productName: "P",
              quantity: 1,
              rowNumber: 2,
              unitCost: "1.00",
              variantId: "0199c2d0-0000-7000-9000-0000000000aa",
            },
          ],
        },
        { receive: () => Promise.reject(error) }
      );
    await expect(send(rpcError("TOO_MANY_REQUESTS"))).rejects.toThrow();
    await expect(send(rpcError("INTERNAL_SERVER_ERROR"))).rejects.toThrow();
    await expect(send(new Error("offline"))).rejects.toThrow();
  });
});
