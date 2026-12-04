import { describe, expect, it } from "vitest";
import { IMPORT_MAX_BYTES } from "../product-import-csv";
import { previewImport } from "../product-import-rows";
import { createImportRun } from "../product-import-send";
import {
  estimateText,
  headerNotes,
  planImport,
  readImportFile,
  stockEntered,
} from "./import-model";

let counter = 0;
const newId = () => {
  counter += 1;
  return `0199c2d0-0000-7000-8000-${String(counter).padStart(12, "0")}`;
};

function planOf(text: string) {
  const result = previewImport(new TextEncoder().encode(text), []);
  if (result.kind !== "ok") {
    throw new Error(`expected a file that reads: ${result.problem}`);
  }
  return planImport(result, [], null);
}

describe("the edges of the import", () => {
  it("reads a file of exactly the size of an import", async () => {
    const exact = {
      arrayBuffer: () => Promise.resolve(new Uint8Array([65]).buffer),
      size: IMPORT_MAX_BYTES,
    };
    expect(await readImportFile(exact)).toEqual({
      bytes: new Uint8Array([65]),
      kind: "ok",
    });
  });

  it("writes a header of exactly 60 characters whole and cuts one of 61", () => {
    const sixty = "M".repeat(60);
    const plan60 = planOf(`Produto;Preço;${sixty}\nCamiseta;49,90;x`);
    expect(headerNotes(plan60).at(-1)).toBe(`A coluna “${sixty}” não é usada.`);
    const plan61 = planOf(`Produto;Preço;${sixty}M\nCamiseta;49,90;x`);
    expect(headerNotes(plan61).at(-1)).toBe(
      `A coluna “${sixty}…” não é usada.`
    );
  });

  it("gives the estimate from the third answered row, and none before time has passed", () => {
    expect(estimateText(3, 90_000, 9)).toBe("Faltam cerca de 5 minutos.");
    expect(estimateText(3, 0, 5)).toBeNull();
    expect(estimateText(2, 90_000, 9)).toBeNull();
  });

  it("says the stock date only when a row with a quantity entered", () => {
    const plan = planOf("Produto;Preço;Qtd\nCamiseta;49,90;\nMeia;12;2");
    const run = createImportRun(plan.toSend, newId);
    const entered = (
      names: readonly string[],
      status: "created" | "repeated"
    ) => {
      run.results.clear();
      for (const row of run.rows) {
        if (names.includes(row.name)) {
          run.results.set(row.rowNumber, {
            productId: row.productId,
            rowNumber: row.rowNumber,
            status,
          });
        }
      }
      return stockEntered(run);
    };
    expect(entered(["Camiseta"], "created")).toBe(false);
    expect(entered(["Camiseta"], "repeated")).toBe(false);
    expect(entered(["Meia"], "created")).toBe(true);
    expect(entered(["Meia"], "repeated")).toBe(true);
    expect(entered(["Camiseta", "Meia"], "created")).toBe(true);
  });
});
