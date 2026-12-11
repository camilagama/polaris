import { describe, expect, it } from "vitest";

import { isUuid } from "./uuid";

describe("isUuid", () => {
  it("accepts v4 and v7 in lower and upper case", () => {
    expect(isUuid("3f2b8c1e-5a4d-4b7e-9c1a-0d2e4f6a8b10")).toBe(true);
    expect(isUuid("3F2B8C1E-5A4D-4B7E-9C1A-0D2E4F6A8B10")).toBe(true);
    expect(isUuid("01900000-0000-7000-8000-000000000000")).toBe(true);
    expect(isUuid("01900000-0000-7ABC-BABC-00000000000F")).toBe(true);
  });

  it("refuses the nil uuid (version 0)", () => {
    expect(isUuid("00000000-0000-0000-0000-000000000000")).toBe(false);
  });

  it("refuses a version above 8", () => {
    expect(isUuid("3f2b8c1e-5a4d-9b7e-9c1a-0d2e4f6a8b10")).toBe(false);
  });

  it("refuses a variant outside 8, 9, a and b", () => {
    expect(isUuid("3f2b8c1e-5a4d-4abc-c000-0d2e4f6a8b10")).toBe(false);
    expect(isUuid("3f2b8c1e-5a4d-4abc-7000-0d2e4f6a8b10")).toBe(false);
  });

  it("refuses text that is not in the canonical format", () => {
    expect(isUuid("3f2b8c1e5a4d4b7e9c1a0d2e4f6a8b10")).toBe(false);
    expect(isUuid(" 3f2b8c1e-5a4d-4b7e-9c1a-0d2e4f6a8b10")).toBe(false);
    expect(isUuid("3f2b8c1e-5a4d-4b7e-9c1a-0d2e4f6a8b10 ")).toBe(false);
    expect(isUuid("3f2b8c1e-5a4d-4b7e-9c1a-0d2e4f6a8b10\n")).toBe(false);
    expect(isUuid("not-a-uuid")).toBe(false);
    expect(isUuid("")).toBe(false);
  });

  it("refuses values that are not strings", () => {
    expect(isUuid(42)).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid({})).toBe(false);
  });
});
