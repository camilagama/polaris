import { describe, expect, it } from "vitest";
import { SAVE_CHANGES_TEXT, SAVING_TEXT, submitText } from "./save-text";

describe("save texts", () => {
  it("SAVING_TEXT is the phrase of the submit button in flight, byte by byte", () => {
    expect(SAVING_TEXT).toBe("Salvando…");
    expect(SAVING_TEXT).toHaveLength(9);
  });

  it("SAVE_CHANGES_TEXT is the phrase of the submit button that edits, byte by byte", () => {
    expect(SAVE_CHANGES_TEXT).toBe("Salvar alterações");
  });

  it("submitText: saving wins over editing, editing gives the save-changes text, else the create text", () => {
    expect(submitText(true, true, "x")).toBe(SAVING_TEXT);
    expect(submitText(true, false, "x")).toBe(SAVING_TEXT);
    expect(submitText(false, true, "x")).toBe(SAVE_CHANGES_TEXT);
    expect(submitText(false, false, "x")).toBe("x");
  });
});
