import { describe, expect, it } from "vitest";
import { parseJsonc } from "./wrangler-config.mjs";

describe("parseJsonc: comments", () => {
  it("drops a line comment on the last line, with no line break after it", () => {
    expect(parseJsonc('{ "a": 1 } // the end')).toEqual({ a: 1 });
  });

  it("drops a block comment that spans lines and holds quotes, commas and slashes", () => {
    expect(parseJsonc('{ "a": 1, /* "b": 2,\n // c\n */ "d": 3 }')).toEqual({
      a: 1,
      d: 3,
    });
  });

  it("does not end a block comment at the slash of its own opening", () => {
    expect(parseJsonc('{ "a": 1 /*/ still inside */ }')).toEqual({ a: 1 });
  });

  it("drops a block comment that opens the file", () => {
    expect(parseJsonc('/* head */ { "a": 1 }')).toEqual({ a: 1 });
  });
});

describe("parseJsonc: strings are copied as they are", () => {
  it("keeps comment marks, commas and brackets inside a string", () => {
    expect(
      parseJsonc('{ "url": "https://a.example/*x*/", "list": "[1,]" }')
    ).toEqual({ list: "[1,]", url: "https://a.example/*x*/" });
  });

  it("keeps an escaped quote inside the string, and a comment mark right after it", () => {
    expect(parseJsonc('{ "a": "x\\" // y", "b": 1 }')).toEqual({
      a: 'x" // y',
      b: 1,
    });
  });

  it("ends the string at the quote after an escaped backslash", () => {
    expect(parseJsonc('{ "path": "C:\\\\", /* c */ "b": 1 }')).toEqual({
      b: 1,
      path: "C:\\",
    });
  });
});

describe("parseJsonc: trailing commas", () => {
  it("drops a comma before } or ] across spaces and line breaks", () => {
    expect(parseJsonc('{ "a": [1,\n 2 ,\n ],\n}')).toEqual({ a: [1, 2] });
  });

  it("drops a comma that only a comment separates from the closing bracket", () => {
    expect(parseJsonc('{ "a": [1, /* last */ ], "b": 2, // end\n }')).toEqual({
      a: [1],
      b: 2,
    });
  });

  it("keeps a comma between two values", () => {
    expect(parseJsonc('{ "a": [1, 2], "b": { "c": 3 } }')).toEqual({
      a: [1, 2],
      b: { c: 3 },
    });
  });
});
