import { describe, expect, it } from "vitest";
import { trimmedCodePoints } from "./trimmed-length";

describe("trimmedCodePoints", () => {
  it("ignores spaces at both ends", () => {
    expect(trimmedCodePoints("  ab  ")).toBe(2);
  });

  it("counts an emoji outside the BMP as one code point", () => {
    expect(trimmedCodePoints("😀")).toBe(1);
  });

  it("is zero for an empty or blank text", () => {
    expect(trimmedCodePoints("")).toBe(0);
    expect(trimmedCodePoints("   ")).toBe(0);
  });
});
