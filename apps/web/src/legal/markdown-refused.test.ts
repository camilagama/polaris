import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, slugify } from "./markdown";

describe("two bold words on one line", () => {
  it("are two separate pieces", () => {
    expect(parseInline("**um** e **dois**")).toEqual([
      { children: [{ kind: "text", text: "um" }], kind: "bold" },
      { kind: "text", text: " e " },
      { children: [{ kind: "text", text: "dois" }], kind: "bold" },
    ]);
  });
});

describe("syntax that would reach the page as loose signs", () => {
  it("is refused for a link with no address", () => {
    expect(() => parseInline("[Termos]()")).toThrow(
      "Link que não é uma página do app"
    );
  });

  it.each(["* item", "___", "---"])("is refused for the line %s", (line) => {
    expect(() => parseMarkdown(line)).toThrow(
      "Sintaxe que o texto legal não aceita"
    );
  });

  it("is refused for a table glued to a paragraph", () => {
    expect(() => parseMarkdown("texto\n| A |\n| --- |\n| 1 |")).toThrow(
      "Falta uma linha em branco antes de"
    );
  });
});

describe("a table separator with alignment colons", () => {
  it("is read as a separator", () => {
    expect(parseMarkdown("| A | B |\n| :--- | ---: |\n| 1 | 2 |")).toEqual([
      {
        header: ["A", "B"],
        kind: "table",
        rows: [[[{ kind: "text", text: "1" }], [{ kind: "text", text: "2" }]]],
      },
    ]);
  });
});

describe("the anchor of a heading that opens with punctuation", () => {
  it("does not start with a dash", () => {
    expect(slugify("(a) Quem somos")).toBe("a-quem-somos");
  });
});
