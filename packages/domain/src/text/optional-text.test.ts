import { describe, expect, it } from "vitest";

import { optionalText } from "./optional-text";

describe("optionalText", () => {
  it("trims the edges", () => {
    expect(optionalText("  Ana  ")).toBe("Ana");
  });

  it("turns blank input into null", () => {
    expect(optionalText("   ")).toBeNull();
    expect(optionalText("")).toBeNull();
  });

  it("turns null and undefined into null", () => {
    expect(optionalText(null)).toBeNull();
    expect(optionalText(undefined)).toBeNull();
  });

  it("keeps inner spaces", () => {
    expect(optionalText("a b")).toBe("a b");
  });
});
