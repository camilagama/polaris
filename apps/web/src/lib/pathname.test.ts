import { describe, expect, it } from "vitest";
import { normalizePathname, withoutTrailingSlashes } from "./pathname";

describe("normalizePathname", () => {
  it.each([
    ["/", "/"],
    ["", "/"],
    ["///", "/"],
    ["/vendas/", "/vendas"],
    ["/vendas///", "/vendas"],
    ["/a/b", "/a/b"],
    ["/a//b/", "/a//b"],
  ])("%j vira %j", (input, expected) => {
    expect(normalizePathname(input)).toBe(expected);
  });
});

describe("withoutTrailingSlashes", () => {
  it.each([
    ["/", ""],
    ["///", ""],
    ["", ""],
    ["/vendas/", "/vendas"],
    ["/a//b/", "/a//b"],
  ])("%j vira %j", (input, expected) => {
    expect(withoutTrailingSlashes(input)).toBe(expected);
  });
});
