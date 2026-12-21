import { describe, expect, it } from "vitest";
import { csvCell } from "./csv";

describe("csvCell edges", () => {
  it("quotes a cell with a bare carriage return, so a reader does not start a new row", () => {
    expect(csvCell("a\rb")).toBe('"a\rb"');
  });

  it("never prefixes a number: a small or infinite negative stays a number", () => {
    expect(csvCell(-1e-7)).toBe("-1e-7");
    expect(csvCell(Number.NEGATIVE_INFINITY)).toBe("-Infinity");
  });

  it("still prefixes the same text when it is a string, because it is not a plain number", () => {
    expect(csvCell("-1e-7")).toBe("'-1e-7");
  });
});
