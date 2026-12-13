import { describe, expect, it } from "vitest";
import { SAVE_CHANGES_TEXT, SAVING_TEXT } from "./save-text";

describe("save texts", () => {
  it("SAVING_TEXT is the phrase of the submit button in flight, byte by byte", () => {
    expect(SAVING_TEXT).toBe("Salvando…");
    expect(SAVING_TEXT).toHaveLength(9);
  });

  it("SAVE_CHANGES_TEXT is the phrase of the submit button that edits, byte by byte", () => {
    expect(SAVE_CHANGES_TEXT).toBe("Salvar alterações");
  });
});
