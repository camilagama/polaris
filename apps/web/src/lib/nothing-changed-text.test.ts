import { describe, expect, it } from "vitest";
import { NOTHING_CHANGED_TEXT } from "./nothing-changed-text";

describe("NOTHING_CHANGED_TEXT", () => {
  it("is the phrase of the notice that says a save changed nothing, byte by byte", () => {
    expect(NOTHING_CHANGED_TEXT).toBe("Nada mudou.");
  });
});
