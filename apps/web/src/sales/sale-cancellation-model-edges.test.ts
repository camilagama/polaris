import { describe, expect, it } from "vitest";
import {
  type CancelState,
  editCancelNote,
  editCancelReason,
  initialCancelState,
  openCancel,
  reviewCancel,
} from "./sale-cancellation-model";

const closed = initialCancelState();
const editing = openCancel(closed);
const sending: CancelState = {
  ...editing,
  submission: { phase: "submitting" },
};

describe("the edges of the cancellation panel", () => {
  it("ignores typing while the panel is closed", () => {
    expect(editCancelReason(closed, "other")).toBe(closed);
    expect(editCancelNote(closed, "x")).toBe(closed);
  });

  it("ignores typing while the attempt is on its way, even with the panel open", () => {
    expect(editCancelReason(sending, "other")).toBe(sending);
    expect(editCancelNote(sending, "x")).toBe(sending);
  });

  it("does not reopen a panel that is already in confirmation, nor one that is sending", () => {
    const confirming = reviewCancel(editCancelReason(editing, "entry_error"));
    expect(confirming.step).toBe("confirming");
    expect(openCancel(confirming)).toBe(confirming);
    const closedAndSending: CancelState = {
      ...closed,
      submission: { phase: "submitting" },
    };
    expect(openCancel(closedAndSending)).toBe(closedAndSending);
  });

  it("does not move to confirmation from a closed panel, nor while sending", () => {
    expect(reviewCancel(closed)).toBe(closed);
    const readyAndSending: CancelState = {
      ...editCancelReason(editing, "entry_error"),
      submission: { phase: "submitting" },
    };
    expect(reviewCancel(readyAndSending)).toBe(readyAndSending);
  });
});
