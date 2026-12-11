import { describe, expect, it } from "vitest";
import { hexOf } from "./hex";

const lowercaseHexPattern = /^[0-9a-f]*$/;

describe("hexOf", () => {
  it("writes two lowercase characters per byte, keeping the leading zero", () => {
    expect(hexOf(new Uint8Array([0x00, 0x0f, 0xa0, 0xff]))).toBe("000fa0ff");
  });

  it("is empty for no bytes", () => {
    expect(hexOf(new Uint8Array())).toBe("");
  });

  it("uses only lowercase hex digits for every byte value", () => {
    const every = new Uint8Array(256).map((_, index) => index);
    const text = hexOf(every);
    expect(text).toHaveLength(512);
    expect(text).toMatch(lowercaseHexPattern);
  });
});
