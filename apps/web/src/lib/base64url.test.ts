import { describe, expect, it } from "vitest";
import { fromBase64Url, toBase64Url } from "./base64url";

const ALL_BYTES = Uint8Array.from({ length: 256 }, (_, index) => index);

describe("base64url", () => {
  it("round-trips every byte value and every length remainder", () => {
    for (let length = 0; length <= ALL_BYTES.length; length += 1) {
      const bytes = ALL_BYTES.slice(0, length);
      expect(fromBase64Url(toBase64Url(bytes))).toEqual(bytes);
    }
  });

  it("writes no padding", () => {
    for (const length of [1, 2, 3, 4, 5]) {
      expect(toBase64Url(ALL_BYTES.slice(0, length))).not.toContain("=");
    }
  });

  it("uses - and _ where base64 has + and /", () => {
    const bytes = Uint8Array.from([0xfb, 0xff, 0xfe]);
    expect(btoa(String.fromCharCode(...bytes))).toBe("+//+");
    expect(toBase64Url(bytes)).toBe("-__-");
    expect(fromBase64Url("-__-")).toEqual(bytes);
  });

  it("accepts the empty text as no bytes", () => {
    expect(fromBase64Url("")).toEqual(new Uint8Array());
  });

  it("refuses a length of 1 modulo 4, a character outside the alphabet and padding", () => {
    expect(fromBase64Url("a")).toBeUndefined();
    expect(fromBase64Url("abcde")).toBeUndefined();
    expect(fromBase64Url("ab+c")).toBeUndefined();
    expect(fromBase64Url("ab/c")).toBeUndefined();
    expect(fromBase64Url("ab=c")).toBeUndefined();
    expect(fromBase64Url("abc=")).toBeUndefined();
  });
});
