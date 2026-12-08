import { describe, expect, expectTypeOf, it } from "vitest";
import { isOneOf } from "./is-one-of";

const FIELDS = ["name", "amount"] as const;

describe("isOneOf", () => {
  it("returns true for a value in the list", () => {
    expect(isOneOf(FIELDS, "name")).toBe(true);
    expect(isOneOf(FIELDS, "amount")).toBe(true);
  });

  it("returns false for a value outside the list", () => {
    expect(isOneOf(FIELDS, "other")).toBe(false);
    expect(isOneOf(FIELDS, "Name")).toBe(false);
  });

  it("returns false for the empty string", () => {
    expect(isOneOf(FIELDS, "")).toBe(false);
  });

  it("narrows the value to the list's union", () => {
    const value: string = "name";
    if (isOneOf(FIELDS, value)) {
      expectTypeOf(value).toEqualTypeOf<"name" | "amount">();
    }
  });
});
