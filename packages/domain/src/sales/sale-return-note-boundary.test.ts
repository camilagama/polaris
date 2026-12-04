import { describe, expect, it } from "vitest";
import {
  MAX_RETURN_NOTE_CODE_POINTS,
  normalizeReturnSaleCommand,
} from "./sale-return";

function command(reasonNote: string) {
  return {
    commandId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a11",
    commandVersion: 1,
    items: [{ position: 0, restockedQuantity: 1, returnedQuantity: 2 }],
    reasonCode: "other",
    reasonNote,
    saleId: "0190a9d2-7c4c-7b2f-9c0e-5f4f4f0d6a12",
  } as Parameters<typeof normalizeReturnSaleCommand>[0];
}

describe("sale return note boundary", () => {
  it("accepts a note of exactly the maximum number of characters", () => {
    const note = "x".repeat(MAX_RETURN_NOTE_CODE_POINTS);

    expect(MAX_RETURN_NOTE_CODE_POINTS).toBe(500);
    expect(normalizeReturnSaleCommand(command(note)).reasonNote).toBe(note);
  });

  it("accepts a note of exactly the maximum made of two-unit characters", () => {
    const note = "😀".repeat(MAX_RETURN_NOTE_CODE_POINTS);

    expect(note.length).toBe(1000);
    expect([...note]).toHaveLength(500);
    expect(normalizeReturnSaleCommand(command(note)).reasonNote).toBe(note);
  });
});
