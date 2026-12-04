import { describe, expect, it } from "vitest";
import {
  backToCancelEditing,
  type CancelState,
  editCancelNote,
  editCancelReason,
  initialCancelState,
  isCancelLocked,
  mapCancelError,
  openCancel,
  reviewCancel,
} from "./sale-cancellation-model";

const unknownOutcome = mapCancelError(new TypeError("network"));

function lockedAt(step: CancelState["step"]): CancelState {
  return {
    ...initialCancelState(),
    draft: { reasonCode: "entry_error", reasonNote: "" },
    step,
    submission: {
      confirmingDiscard: false,
      failure: unknownOutcome,
      phase: "locked",
    },
  };
}

describe("cancellation lock in the locked phase", () => {
  it("is locked only because the phase is locked, whatever the step", () => {
    for (const step of ["closed", "editing", "confirming"] as const) {
      expect(isCancelLocked(lockedAt(step))).toBe(true);
    }
    expect(isCancelLocked(initialCancelState())).toBe(false);
  });

  it("does not open the panel", () => {
    const state = lockedAt("closed");
    expect(openCancel(state)).toBe(state);
  });

  it("does not change the reason or the note", () => {
    const state = lockedAt("editing");
    expect(editCancelReason(state, "other")).toBe(state);
    expect(editCancelReason(state, "")).toBe(state);
    expect(editCancelNote(state, "mudou")).toBe(state);
  });

  it("does not go to the confirmation step", () => {
    const state = lockedAt("editing");
    expect(reviewCancel(state)).toBe(state);
  });

  it("does not go back to editing", () => {
    const state = lockedAt("confirming");
    expect(backToCancelEditing(state)).toBe(state);
  });

  it("changes the same states once unlocked", () => {
    const idle = { phase: "idle" } as const;
    const closed = { ...lockedAt("closed"), submission: idle };
    const editing = { ...lockedAt("editing"), submission: idle };
    const confirming = { ...lockedAt("confirming"), submission: idle };
    expect(openCancel(closed).step).toBe("editing");
    expect(editCancelReason(editing, "other").draft.reasonCode).toBe("other");
    expect(editCancelNote(editing, "x").draft.reasonNote).toBe("x");
    expect(reviewCancel(editing).step).toBe("confirming");
    expect(backToCancelEditing(confirming).step).toBe("editing");
  });
});
