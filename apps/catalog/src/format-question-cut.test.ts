import { describe, expect, it } from "vitest";
import { productQuestion } from "./format";

const page = "https://catalogo.example/loja/p/1";
const asked = (name: string) =>
  `Olá! Tenho uma pergunta sobre ${name}: ${page}`;

describe("where the question cuts a long product name", () => {
  it("keeps a name of 120 characters whole, with no ellipsis", () => {
    const name = "a".repeat(120);
    expect(productQuestion(name, page)).toBe(asked(name));
  });

  it("cuts at 120 characters from the 121st on", () => {
    expect(productQuestion("a".repeat(121), page)).toBe(
      asked(`${"a".repeat(120)}…`)
    );
  });

  it("never splits an emoji that straddles the cut, so the link can still be built", () => {
    const text = productQuestion(`a${"🎉".repeat(200)}`, page);
    expect(text).toBe(asked(`a${"🎉".repeat(119)}…`));
    expect(() => encodeURIComponent(text)).not.toThrow();
  });
});
