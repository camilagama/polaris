import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AMOUNT_PLACEHOLDER,
  parseProviderJson,
  stringifyWithAmount,
} from "./json";
import { ProviderResponseMalformedError } from "./provider-port";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("parseProviderJson in a runtime without the source text of a number", () => {
  it("refuses the answer instead of reading the amount as a float", () => {
    const { parse } = JSON;
    // calls the reviver with key and value only, as a runtime older than ES2025 does
    vi.spyOn(JSON, "parse").mockImplementation((text, reviver) =>
      parse(text, (key, value) => reviver?.call(null, key, value))
    );

    // the control: without a number, the same mock still parses
    expect(parseProviderJson('{"value":"x"}')).toEqual({ value: "x" });
    expect(() => parseProviderJson('{"value":49.90}')).toThrow(
      ProviderResponseMalformedError
    );
  });
});

describe("stringifyWithAmount and a text field of the payer", () => {
  it("does not take a field that reads like the placeholder's name for the amount", () => {
    expect(
      stringifyWithAmount(
        { name: "polaris-amount", value: AMOUNT_PLACEHOLDER },
        "24.90"
      )
    ).toBe('{"name":"polaris-amount","value":24.90}');
  });
});
