import { describe, expect, it } from "vitest";
import { rowsOf } from "./query-rows";

describe("rowsOf", () => {
  it("returns the same array when the driver answers with the array itself", () => {
    const answer = [{ id: 1 }];
    expect(rowsOf<{ id: number }>(answer)).toBe(answer);
  });

  it("reads the rows of a `{ rows }` answer", () => {
    expect(rowsOf<{ id: number }>({ rows: [{ id: 1 }] })).toEqual([{ id: 1 }]);
  });

  it("keeps an empty `{ rows }` answer empty", () => {
    expect(rowsOf({ rows: [] })).toEqual([]);
  });

  it("treats an answer without rows as no rows", () => {
    expect(rowsOf({})).toEqual([]);
  });
});
