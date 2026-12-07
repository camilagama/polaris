import { describe, expect, it } from "vitest";
import {
  editReturned,
  editReturnNote,
  initialReturnState,
  isReturnDraftChanged,
  openReturn,
  type ReturnTableRow,
  reviewReturn,
} from "./sale-return-model";

const ROWS: ReturnTableRow[] = [
  {
    available: 3,
    label: "Camiseta",
    position: 0,
    restocked: 0,
    returned: 0,
    sold: 3,
  },
];

const opened = () => openReturn(initialReturnState(), ROWS);

describe("opening the return panel", () => {
  it("keeps what was typed when it is opened again while it is open", () => {
    const typed = editReturned(opened(), 0, "2");

    expect(openReturn(typed, ROWS).draft.lines[0]?.returned).toBe("2");
  });
});

describe("whether the open panel holds something not sent", () => {
  it("counts a note with a letter but not one of only spaces", () => {
    expect(isReturnDraftChanged(editReturnNote(opened(), "   "))).toBe(false);
    expect(isReturnDraftChanged(editReturnNote(opened(), "  x "))).toBe(true);
  });
});

describe("reviewing the return", () => {
  it("stops showing the errors once the review passes", () => {
    const refused = reviewReturn(opened());
    expect(refused.showErrors).toBe(true);
    expect(refused.step).toBe("editing");

    const fixed = reviewReturn(editReturned(refused, 0, "1"));

    expect(fixed.step).toBe("confirming");
    expect(fixed.showErrors).toBe(false);
  });
});
