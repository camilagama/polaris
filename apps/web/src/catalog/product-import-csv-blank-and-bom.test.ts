import { describe, expect, it } from "vitest";
import { decodeSpreadsheet, parseCsv } from "./product-import-csv";

/** Blank lines and a first byte that only looks like a mark. The files are written by hand. */
describe("a file whose first byte only looks like a byte-order mark", () => {
  it("is read as the Excel of Portuguese, not as UTF-16", () => {
    expect(decodeSpreadsheet(new Uint8Array([0xff, 0x41]))).toEqual({
      encoding: "windows-1252",
      kind: "ok",
      text: "ÿA",
    });
    expect(decodeSpreadsheet(new Uint8Array([0xfe, 0x41]))).toEqual({
      encoding: "windows-1252",
      kind: "ok",
      text: "þA",
    });
  });
});

describe("a spreadsheet with lines that look empty", () => {
  it("takes the separator from the first line that has more than spaces", () => {
    expect(parseCsv("   \nNome;Preço\nA;1\n")).toMatchObject({
      header: ["Nome", "Preço"],
      kind: "ok",
      separator: ";",
    });
  });

  it("skips a line of cells with only spaces, and still counts its row", () => {
    expect(parseCsv("Nome;Preço\n ; \nA;1\n")).toMatchObject({
      kind: "ok",
      records: [{ cells: ["A", "1"], rowNumber: 3 }],
    });
  });
});
