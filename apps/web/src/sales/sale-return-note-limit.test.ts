import { describe, expect, it } from "vitest";
import {
  editReturned,
  initialReturnState,
  openReturn,
  type ReturnDraft,
  type ReturnState,
  returnNoteCounterText,
  returnTableRows,
  validateReturnDraft,
} from "./sale-return-model";

const rows = returnTableRows(
  [
    {
      availableToReturn: 2,
      position: 0,
      restockedQuantity: 1,
      returnedQuantity: 1,
      sold: 3,
    },
    {
      availableToReturn: 0,
      position: 1,
      restockedQuantity: 1,
      returnedQuantity: 1,
      sold: 1,
    },
    {
      availableToReturn: 4,
      position: 2,
      restockedQuantity: 0,
      returnedQuantity: 0,
      sold: 4,
    },
  ],
  new Map([
    [0, "Camiseta — Azul"],
    [1, "Boné"],
  ])
);

function editing(): ReturnState {
  return openReturn(initialReturnState(), rows);
}

function ready(): ReturnState {
  return editReturned(editing(), 0, "2");
}

function draftOf(state: ReturnState): ReturnDraft {
  return state.draft;
}

function withNote(reasonNote: string) {
  return validateReturnDraft({
    ...draftOf(ready()),
    reasonCode: "defective",
    reasonNote,
  });
}

function counterOf(reasonNote: string): string {
  return returnNoteCounterText({ ...draftOf(ready()), reasonNote });
}

describe("the return note limit counts code points", () => {
  it("accepts exactly 500 emoji, which are 1000 UTF-16 units", () => {
    const note = "😀".repeat(500);
    expect(note.length).toBe(1000);
    const result = withNote(note);
    expect(result.errors.note).toBeUndefined();
    expect(result.input?.reasonNote).toBe(note);
  });

  it("refuses 501 emoji", () => {
    const result = withNote("😀".repeat(501));
    expect(result.input).toBeNull();
    expect(result.errors.note).toContain("500");
  });

  it("accepts exactly 500 plain characters", () => {
    const note = "x".repeat(500);
    const result = withNote(note);
    expect(result.errors.note).toBeUndefined();
    expect(result.input?.reasonNote).toBe(note);
  });

  it("refuses 501 plain characters", () => {
    const result = withNote("x".repeat(501));
    expect(result.input).toBeNull();
    expect(result.errors.note).toContain("500");
  });
});

describe("the spaces at the ends of the return note do not count", () => {
  it("accepts 500 characters with spaces on both sides and stores them trimmed", () => {
    const result = withNote(` ${"x".repeat(500)} `);
    expect(result.errors.note).toBeUndefined();
    expect(result.input?.reasonNote).toBe("x".repeat(500));
  });

  it("refuses 501 characters with spaces on both sides", () => {
    const result = withNote(` ${"x".repeat(501)} `);
    expect(result.input).toBeNull();
    expect(result.errors.note).toContain("500");
  });
});

describe("the return note counter", () => {
  it("starts at 0/500", () => {
    expect(counterOf("")).toBe("0/500");
  });

  it("ignores the spaces at the ends", () => {
    expect(counterOf("  ab  ")).toBe("2/500");
  });

  it("counts an emoji as one", () => {
    expect(counterOf("😀".repeat(500))).toBe("500/500");
  });

  it("goes past the limit instead of stopping at it", () => {
    expect(counterOf("😀".repeat(501))).toBe("501/500");
  });
});
