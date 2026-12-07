import type { SaleDetailReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  restockedSteps,
  returnedSteps,
  returnTableRows,
} from "./sale-return-model";

/** The return table and the taps of the quantity fields, with out-of-order lines and spaces. The values are written by hand. */
function line(
  position: number,
  sold: number
): SaleDetailReadModel["returnSummary"][number] {
  return {
    availableToReturn: sold,
    position,
    restockedQuantity: 0,
    returnedQuantity: 0,
    sold,
  };
}

describe("the table of what can still be returned", () => {
  it("lists the items by position, whatever order the server sends them in", () => {
    const rows = returnTableRows(
      [line(2, 5), line(0, 3), line(1, 4)],
      new Map()
    );

    expect(rows.map((row) => row.position)).toEqual([0, 1, 2]);
    expect(rows.map((row) => row.label)).toEqual([
      "Item 1",
      "Item 2",
      "Item 3",
    ]);
  });
});

describe("the + of «Devolver agora»", () => {
  it("starts at 1 from a field with only spaces, and not at all when nothing is available", () => {
    expect(returnedSteps("   ", 3).more).toBe("1");
    expect(returnedSteps("", 0).more).toBeNull();
  });

  it("reads a number that has spaces around it", () => {
    expect(returnedSteps(" 2 ", 5)).toEqual({ less: "1", more: "3" });
  });
});

describe("the taps of «Volta ao estoque»", () => {
  it("count a field with only spaces as zero", () => {
    expect(restockedSteps("   ", "2")).toEqual({ less: null, more: "1" });
  });
});
