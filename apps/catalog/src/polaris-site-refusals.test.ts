import { describe, expect, it } from "vitest";
import { polarisSiteHref } from "./polaris-site";

describe("a configured site address that would be rewritten or leak", () => {
  it.each([
    ["a password with no user", "https://:senha@polaris.example"],
    ["a space inside", "https://polaris.example/a b"],
    ["a DEL character", "https://polaris.example/a\u007f"],
  ])("is no link for %s", (_name, value) => {
    expect(polarisSiteHref(value)).toBeNull();
  });
});
