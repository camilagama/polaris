import { describe, expect, it } from "vitest";
import { jsonByteLength } from "./json-bytes";

const encoder = new TextEncoder();
const exact = (value: unknown) =>
  encoder.encode(JSON.stringify(value)).byteLength;

describe("jsonByteLength: cases the main test does not separate", () => {
  it.each([
    ["a lone backslash", "C:\\dados"],
    ["only a backslash", "\\"],
    ["decimals whose text is not as short as 12.5", [0.125, -0.0625, 1.2345]],
    ["a decimal in an object", { rate: 0.1 }],
    ["a date by itself", new Date(Date.UTC(2026, 0, 1))],
    ["dates in a list", [new Date(Date.UTC(2026, 0, 1)), 1]],
    [
      "an object with toJSON in an object",
      { at: { toJSON: () => "2026-01-01" }, n: 1 },
    ],
  ])("is the size of JSON.stringify for %s", (_, value) => {
    expect(jsonByteLength(value)).toBe(exact(value));
  });
});
