import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown } from "./markdown";

/**
 * Edges of the restricted Markdown of the legal texts: a link that comes before a bold word on the same line stays
 * first, a table row typed with spaces after its last bar still reads as a row, every cell of the separator line has
 * to be a separator, and a line of spaces is a blank line. The texts are written by hand.
 */
describe("a line with a link and a bold word", () => {
  it("keeps the link first when it comes first", () => {
    expect(parseInline("[Termos](/termos) e **aviso**")).toEqual([
      { href: "/termos", kind: "link", text: "Termos" },
      { kind: "text", text: " e " },
      { children: [{ kind: "text", text: "aviso" }], kind: "bold" },
    ]);
  });
});

describe("a table whose rows end with spaces after the last bar", () => {
  it("reads the same columns as a row without them", () => {
    const [table] = parseMarkdown("| A | B |  \n| --- | --- |  \n| 1 | 2 |  ");

    expect(table).toEqual({
      header: ["A", "B"],
      kind: "table",
      rows: [[[{ kind: "text", text: "1" }], [{ kind: "text", text: "2" }]]],
    });
  });
});

describe("the separator line of a table", () => {
  it("is refused when only some of its cells are separators", () => {
    expect(() => parseMarkdown("| A | B |\n| --- | x |\n| 1 | 2 |")).toThrow(
      "Tabela sem linha de separação"
    );
  });
});

describe("a line of spaces between two paragraphs", () => {
  it("is a blank line, so there are two paragraphs", () => {
    expect(parseMarkdown("primeiro\n   \nsegundo")).toEqual([
      { children: [{ kind: "text", text: "primeiro" }], kind: "paragraph" },
      { children: [{ kind: "text", text: "segundo" }], kind: "paragraph" },
    ]);
  });
});
