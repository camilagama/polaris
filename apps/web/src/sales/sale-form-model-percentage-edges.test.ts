import { describe, expect, it } from "vitest";
import { formatPercentage, parsePercentageText } from "./sale-form-model";

describe("a percentage typed or kept with spaces and many digits", () => {
  it("is shown without the spaces around it", () => {
    expect(formatPercentage(" 2.500000 ")).toBe("2,5%");
  });

  it("reads a field with only spaces as empty, not as invalid", () => {
    expect(parsePercentageText("   ")).toEqual({ kind: "empty" });
  });

  it("takes 12 whole digits and calls 13 too large", () => {
    expect(parsePercentageText("1".repeat(12))).toEqual({
      kind: "ok",
      value: "1".repeat(12),
    });
    expect(parsePercentageText("1".repeat(13))).toEqual({ kind: "too_large" });
  });
});
