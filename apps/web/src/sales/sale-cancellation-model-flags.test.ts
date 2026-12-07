import { describe, expect, it } from "vitest";
import {
  editCancelNote,
  editCancelReason,
  initialCancelState,
  isCancelDraftChanged,
  mapCancelError,
  noteCounterText,
  openCancel,
  prepareCancelSubmission,
  reviewCancel,
} from "./sale-cancellation-model";

const refusal = (code: string) => Object.assign(new Error(code), { code });

describe("what a refusal of the cancel flags", () => {
  it("keeps the sale as it is and the attempt when the refusal is only a no", () => {
    expect(mapCancelError(refusal("UNAUTHORIZED"))).toEqual({
      discardAttempt: false,
      message: "A alteração da venda não foi feita.",
      reason: null,
      reloadDetail: false,
      unknownOutcome: false,
    });
  });
});

describe("the cancel panel before it is opened", () => {
  it("starts closed, with no attempt and no errors shown", () => {
    expect(initialCancelState()).toEqual({
      attempt: null,
      draft: { reasonCode: "", reasonNote: "" },
      showErrors: false,
      step: "closed",
      submission: { phase: "idle" },
    });
  });
});

describe("the open panel", () => {
  it("is not changed by a note of only spaces, and is by one with a letter", () => {
    const editing = openCancel(initialCancelState());

    expect(isCancelDraftChanged(editCancelNote(editing, "   "))).toBe(false);
    expect(isCancelDraftChanged(editCancelNote(editing, " a "))).toBe(true);
  });

  it("counts the note without the spaces around it", () => {
    expect(
      noteCounterText({ reasonCode: "other", reasonNote: "  abc  " })
    ).toBe("3/500");
  });

  it("stops showing the errors once the review passes", () => {
    const editing = editCancelReason(openCancel(initialCancelState()), "other");

    const refused = reviewCancel(editing);
    expect(refused.showErrors).toBe(true);
    expect(refused.step).toBe("editing");

    const passed = reviewCancel(editCancelNote(refused, "Cliente desistiu"));
    expect(passed.step).toBe("confirming");
    expect(passed.showErrors).toBe(false);
  });
});

describe("a send from the confirmation step whose draft stopped being valid", () => {
  it("is refused as not started, with the draft message", () => {
    const state = {
      ...initialCancelState(),
      draft: { reasonCode: "other" as const, reasonNote: "" },
      step: "confirming" as const,
    };

    const prepared = prepareCancelSubmission({
      createId: () => "command-1",
      organizationId: "11111111-1111-4111-8111-111111111111",
      saleId: "22222222-2222-4222-8222-222222222222",
      state,
    });

    expect(prepared.ok).toBe(false);
    expect(prepared.state.submission).toMatchObject({
      failure: { message: "Revise o motivo e a observação do cancelamento." },
      phase: "failed",
    });
  });
});
