import { describe, expect, it } from "vitest";
import { bestIndex } from "./chart-data";

const days = (values: number[]) =>
  values.map((value, index) => ({ label: `d${index}`, value }));

describe("bestIndex with the smallest series that can have a best day", () => {
  it("marks the higher of two different days, whichever comes first", () => {
    expect(bestIndex(days([10, 30]))).toBe(1);
    expect(bestIndex(days([30, 10]))).toBe(0);
  });

  it("marks nothing for two equal days, one day or none", () => {
    expect(bestIndex(days([20, 20]))).toBeNull();
    expect(bestIndex(days([20]))).toBeNull();
    expect(bestIndex(days([]))).toBeNull();
  });
});
