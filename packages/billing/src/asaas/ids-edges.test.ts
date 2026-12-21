import { describe, expect, it } from "vitest";
import { isAsaasEventId, isAsaasId, normalizeCheckoutId } from "./ids";

const CHECKOUT = "7a1d5c20-3b4e-4f60-9a8b-0c1d2e3f4a5b";

describe("isAsaasId edges", () => {
  it("refuses a path hidden before a valid-looking ID", () => {
    expect(isAsaasId("sub", "sub_../pay_abc123")).toBe(false);
    expect(isAsaasId("pay", "pay_a/b/sub_abc123")).toBe(false);
    expect(isAsaasId("sub", `sub_${"a".repeat(70)}sub_abc123`)).toBe(false);
  });

  it("answers false, never throws, for a value that only reads like an ID", () => {
    expect(isAsaasId("pay", ["pay_abc123"])).toBe(false);
    expect(isAsaasId("sub", { toString: () => "sub_abc123" })).toBe(false);
  });
});

describe("isAsaasEventId", () => {
  it("accepts the shape the documentation shows, hyphen included", () => {
    expect(isAsaasEventId("evt_0123456789abcdef&100000001")).toBe(true);
    expect(isAsaasEventId("evt_abc-def_ghi")).toBe(true);
  });

  it("holds the bound of the pattern: 150 after the prefix, never 0 or 151", () => {
    expect(isAsaasEventId(`evt_${"a".repeat(150)}`)).toBe(true);
    expect(isAsaasEventId(`evt_${"a".repeat(151)}`)).toBe(false);
    expect(isAsaasEventId("evt_")).toBe(false);
  });

  it("refuses text before the prefix or after the allowed characters", () => {
    expect(isAsaasEventId("x evt_abc")).toBe(false);
    expect(isAsaasEventId("../evt_abc")).toBe(false);
    expect(isAsaasEventId("evt_abc def")).toBe(false);
    expect(isAsaasEventId("evt_abc/../x")).toBe(false);
    expect(isAsaasEventId("evt_abc\n")).toBe(false);
  });

  it("refuses what is not a string, even when it reads like an event ID", () => {
    expect(isAsaasEventId(["evt_abc"])).toBe(false);
    expect(isAsaasEventId(undefined)).toBe(false);
    expect(isAsaasEventId(null)).toBe(false);
  });
});

describe("normalizeCheckoutId edges", () => {
  it("refuses text before the checkout ID", () => {
    expect(normalizeCheckoutId(`x${CHECKOUT}`)).toBeNull();
    expect(normalizeCheckoutId(`../${CHECKOUT}`)).toBeNull();
  });

  it("returns the lowercase ID for an uppercase one", () => {
    expect(normalizeCheckoutId(CHECKOUT.toUpperCase())).toBe(CHECKOUT);
  });
});
