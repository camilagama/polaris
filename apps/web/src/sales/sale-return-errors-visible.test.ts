import { describe, expect, it } from "vitest";
import {
  editReturned,
  editReturnNote,
  editReturnReason,
  initialReturnState,
  openReturn,
  type ReturnState,
  returnTableRows,
  visibleReturnErrors,
} from "./sale-return-model";

const rows = returnTableRows(
  [
    {
      availableToReturn: 2,
      position: 0,
      restockedQuantity: 0,
      returnedQuantity: 0,
      sold: 2,
    },
  ],
  new Map([[0, "Camiseta — Azul"]])
);

function ready(): ReturnState {
  return editReturned(openReturn(initialReturnState(), rows), 0, "1");
}

function withNote(reasonNote: string): ReturnState {
  return editReturnNote(editReturnReason(ready(), "defective"), reasonNote);
}

describe("the return errors shown before a review attempt", () => {
  it("shows a note above the maximum without the other errors, which wait for the review", () => {
    const nothingReturned = editReturnNote(
      editReturnReason(openReturn(initialReturnState(), rows), "defective"),
      "x".repeat(501)
    );
    const visible = visibleReturnErrors(nothingReturned);

    expect(visible.note).toContain("500");
    expect(visible.items).toBeUndefined();
    expect(visible.lines).toEqual({});
  });

  it("does not show a note of exactly the maximum", () => {
    expect(visibleReturnErrors(withNote("x".repeat(500)))).toStrictEqual({
      lines: {},
    });
  });

  it("counts code points: 500 emoji are at the maximum, 501 are over it", () => {
    expect(visibleReturnErrors(withNote("😀".repeat(500)))).toStrictEqual({
      lines: {},
    });
    expect(visibleReturnErrors(withNote("😀".repeat(501))).note).toContain(
      "500"
    );
  });

  it("does not show the other note errors before a review attempt", () => {
    const blankOther = editReturnReason(ready(), "other");

    expect(visibleReturnErrors(blankOther)).toStrictEqual({ lines: {} });
  });

  it("does not show a note that is at the maximum once trimmed", () => {
    const padded = withNote(` ${"x".repeat(500)} `);

    expect(visibleReturnErrors(padded)).toStrictEqual({ lines: {} });
  });
});
