import type {
  ProductImportRowInput,
  ProductImportRowResult,
} from "@polaris/contracts";
import { describe, expect, it, vi } from "vitest";
import type { ImportReadyRow } from "./product-import-rows";
import {
  createImportRun,
  type ImportSendDependencies,
  runImport,
  summarizeImport,
} from "./product-import-send";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";

type SendInput = Parameters<ImportSendDependencies["send"]>[0];

function readyRows(count: number): ImportReadyRow[] {
  return Array.from({ length: count }, (_, index) => ({
    categoryId: null,
    description: null,
    initialStock: null,
    listPrice: "10.00",
    name: `Produto ${index + 1}`,
    rowNumber: index + 2,
    source: {
      category: "",
      description: "",
      listPrice: "10,00",
      name: `Produto ${index + 1}`,
      quantity: "",
      unitCost: "",
    },
  }));
}

let counter = 0;
const newId = () => {
  counter += 1;
  return `0199c2d0-1111-7000-8000-${String(counter).padStart(12, "0")}`;
};

const created = (rows: ProductImportRowInput[]): ProductImportRowResult[] =>
  rows.map((row) => ({
    productId: row.productId,
    rowNumber: row.rowNumber,
    status: "created",
  }));

const rpcError = (code: string) =>
  Object.assign(new Error(code), { code, defined: false });

function setup(count: number, send: ImportSendDependencies["send"]) {
  const run = createImportRun(readyRows(count), newId);
  let clock = 0;
  const dependencies: ImportSendDependencies = {
    now: () => clock,
    organizationId,
    retryAfterMs: () => null,
    send,
    wait: (ms: number) => {
      clock += ms;
      return Promise.resolve();
    },
  };
  return { dependencies, run };
}

describe("a failed row of the import that the server may not have finished", () => {
  it.each([
    ["a gateway that answered badly", rpcError("BAD_GATEWAY")],
    ["a gateway that did not answer in time", rpcError("GATEWAY_TIMEOUT")],
    ["a failure that carries no code at all", new Error("boom")],
  ])(
    "goes again with the same IDs after %s, and the import ends done",
    async (_name, failure) => {
      const productIds: string[] = [];
      const send = vi.fn((input: SendInput) => {
        productIds.push(input.rows[0]?.productId ?? "");
        return productIds.length === 1
          ? Promise.reject(failure)
          : Promise.resolve({ results: created(input.rows) });
      });
      const { dependencies, run } = setup(2, send);

      expect(await runImport(run, dependencies)).toEqual({ kind: "done" });

      expect(productIds).toEqual([
        run.rows[0]?.productId,
        run.rows[0]?.productId,
        run.rows[1]?.productId,
      ]);
      expect(summarizeImport(run)).toMatchObject({ entered: 2, pending: 0 });
    }
  );

  it.each([
    ["BAD_GATEWAY", rpcError("BAD_GATEWAY")],
    ["GATEWAY_TIMEOUT", rpcError("GATEWAY_TIMEOUT")],
  ])(
    "stops as interrupted, not refused, when %s keeps coming back",
    async (_name, failure) => {
      const send = vi.fn(() => Promise.reject(failure));
      const { dependencies, run } = setup(2, send);

      const stop = await runImport(run, dependencies);

      expect(stop.kind).toBe("interrupted");
      expect(send).toHaveBeenCalledTimes(3);
      expect(run.nextIndex).toBe(0);
    }
  );
});
