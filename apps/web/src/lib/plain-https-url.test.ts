import { describe, expect, it } from "vitest";
import { plainHttpsHref } from "./plain-https-url";

const onExample = (hostname: string) => hostname === "pay.example.com";
const refuseAll = () => false;

describe("plainHttpsHref", () => {
  it("returns the href of a clean https address on an allowed host", () => {
    expect(plainHttpsHref("https://pay.example.com/i/123?a=1", onExample)).toBe(
      "https://pay.example.com/i/123?a=1"
    );
  });

  it("hands the hostname alone to the predicate", () => {
    const seen: string[] = [];
    plainHttpsHref("https://pay.example.com/i", (hostname) => {
      seen.push(hostname);
      return true;
    });
    expect(seen).toEqual(["pay.example.com"]);
  });

  it.each([
    ["http", "http://pay.example.com/i"],
    ["a port", "https://pay.example.com:8443/i"],
    ["a user", "https://user@pay.example.com/i"],
    ["a user and a password", "https://user:secret@pay.example.com/i"],
    ["a password alone", "https://:secret@pay.example.com/i"],
    ["javascript:", "javascript:alert(1)"],
    ["text that is not an address", "pay.example.com/i"],
    ["an empty text", ""],
  ])("refuses %s", (_name, value) => {
    expect(plainHttpsHref(value, onExample)).toBeNull();
  });

  it("takes the host after the @, not the one before it", () => {
    expect(
      plainHttpsHref("https://pay.example.com@evil.test/i", onExample)
    ).toBeNull();
    expect(
      plainHttpsHref("https://evil.test@pay.example.com/i", onExample)
    ).toBeNull();
  });

  it("refuses a host with a trailing dot and hands the predicate the lowercase host", () => {
    expect(plainHttpsHref("https://pay.example.com./i", onExample)).toBeNull();
    expect(plainHttpsHref("https://PAY.Example.COM/i", onExample)).toBe(
      "https://pay.example.com/i"
    );
  });

  it("refuses even a clean https address when the predicate refuses the host", () => {
    expect(plainHttpsHref("https://pay.example.com/i", refuseAll)).toBeNull();
  });
});
