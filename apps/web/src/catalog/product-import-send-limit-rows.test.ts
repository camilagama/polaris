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
  return `0199c2d0-2222-7000-8000-${String(counter).padStart(12, "0")}`;
};

function answerFor(
  row: ProductImportRowInput,
  limitRowNumber: number
): ProductImportRowResult {
  return row.rowNumber >= limitRowNumber
    ? { rowNumber: row.rowNumber, status: "limit_reached" }
    : { productId: row.productId, rowNumber: row.rowNumber, status: "created" };
}

describe("the rows left after the plan said it is full", () => {
  it("answers each one limit_reached with its own row number and ends the run at its last row", async () => {
    const run = createImportRun(readyRows(6), newId);
    const limitRowNumber = 4;
    const send = vi.fn((input: SendInput) =>
      Promise.resolve({
        results: input.rows.map((row) => answerFor(row, limitRowNumber)),
      })
    );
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

    expect(await runImport(run, dependencies)).toEqual({
      kind: "limit_reached",
    });

    expect(send).toHaveBeenCalledTimes(3);
    expect(run.nextIndex).toBe(run.rows.length);
    const statuses = run.rows.map((row) => [
      row.rowNumber,
      run.results.get(row.rowNumber)?.rowNumber,
      run.results.get(row.rowNumber)?.status,
    ]);
    expect(statuses).toEqual([
      [2, 2, "created"],
      [3, 3, "created"],
      [4, 4, "limit_reached"],
      [5, 5, "limit_reached"],
      [6, 6, "limit_reached"],
      [7, 7, "limit_reached"],
    ]);
    expect(summarizeImport(run)).toMatchObject({
      entered: 2,
      limitReached: 4,
      pending: 0,
    });
  });
});
