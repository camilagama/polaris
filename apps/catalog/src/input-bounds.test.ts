import { describe, expect, it } from "vitest";
import { parseSlug } from "./input";

describe("the limits of a store address", () => {
  it("takes the shortest and the longest address the database allows", () => {
    expect(parseSlug("abc")).toBe("abc");
    expect(parseSlug("a".repeat(40))).toBe("a".repeat(40));
    expect(parseSlug("ab")).toBeNull();
    expect(parseSlug("a".repeat(41))).toBeNull();
  });

  it("ignores the spaces that come around a copied address", () => {
    expect(parseSlug(" Loja-da-Ana ")).toBe("loja-da-ana");
  });
});
