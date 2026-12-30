import { describe, expect, it } from "vitest";
import {
  filterProducts,
  productInitials,
  searchKey,
  typedNameMatches,
} from "./product-search-model";

describe("searchKey with more than one accent in the word", () => {
  it("takes every accent off, not only the first", () => {
    expect(searchKey("Ação")).toBe("acao");
    expect(searchKey("AÇÃO")).toBe("acao");
  });

  it("finds a name with two accents by the typed text without them", () => {
    const products = [{ name: "Ação" }, { name: "Camiseta" }];

    expect(filterProducts(products, "acao")).toEqual([{ name: "Ação" }]);
  });
});

describe("productInitials", () => {
  it("keeps an i as an i, not as the dotted İ of other locales", () => {
    expect(productInitials("item")).toBe("IT");
    expect(productInitials("ilha")).toBe("IL");
  });

  it("counts a character outside the basic plane as one letter", () => {
    expect(productInitials("😀a b")).toBe("😀A");
  });
});

describe("typedNameMatches with every kind of blank", () => {
  it.each([
    ["tab", "\t"],
    ["line feed", "\n"],
    ["vertical tab", "\v"],
    ["form feed", "\f"],
    ["carriage return", "\r"],
  ])(
    "takes a %s typed between the words as the one space of the name",
    (_label, blank) => {
      expect(typedNameMatches(`Calça${blank}jeans`, "Calça jeans")).toBe(true);
    }
  );

  it("does not join the words: a name with no space is another name", () => {
    expect(typedNameMatches("Calçajeans", "Calça jeans")).toBe(false);
    expect(typedNameMatches("Calça jeans", "Calçajeans")).toBe(false);
  });
});
