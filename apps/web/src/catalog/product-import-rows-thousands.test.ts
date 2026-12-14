import { describe, expect, it } from "vitest";
import { failedImportCsv, failedImportRows } from "./product-import-failed-csv";
import {
  DESCRIPTION_TOO_LONG,
  NAME_TOO_LONG,
  previewImport,
} from "./product-import-rows";

describe("the length limits of the import are written with the thousands separator", () => {
  it("says the description takes up to 5.000 characters", () => {
    expect(DESCRIPTION_TOO_LONG).toBe(
      "A descrição pode ter até 5.000 caracteres."
    );
  });

  it("keeps the name sentence as it was", () => {
    expect(NAME_TOO_LONG).toBe("O nome pode ter até 200 caracteres.");
  });

  it("shows the sentence in a row refused for a long description", () => {
    const text = `Nome;Descrição\nBolsa;${"a".repeat(5001)}\n`;
    const result = previewImport(new TextEncoder().encode(text), []);
    expect(result.kind).toBe("ok");
    if (result.kind !== "ok") {
      return;
    }
    const messages = result.refused.flatMap((row) =>
      row.errors.map((error) => error.message)
    );
    expect(messages).toContain("A descrição pode ter até 5.000 caracteres.");
  });

  it("shows the same sentence in the CSV of the failed rows", () => {
    const text = `Nome;Descrição\nBolsa;${"a".repeat(5001)}\n`;
    const result = previewImport(new TextEncoder().encode(text), []);
    if (result.kind !== "ok") {
      throw new Error(result.problem);
    }
    const csv = failedImportCsv(
      failedImportRows({
        duplicates: [],
        refused: result.refused,
        run: null,
        sources: new Map(),
      })
    );
    expect(csv).toContain(
      "Descrição: A descrição pode ter até 5.000 caracteres."
    );
  });
});
