import { describe, expect, it } from "vitest";
import {
  editReturned,
  editReturnNote,
  editReturnReason,
  initialReturnState,
  isReturnLocked,
  openReturn,
  prepareReturnSubmission,
  type ReturnState,
  returnFailed,
  returnTableRows,
  reviewReturn,
} from "./sale-return-model";

/**
 * The last check before a return is sent. The form accepts any note up to the
 * length limit, but the server refuses text the database cannot keep (a NUL
 * character, a lone surrogate). The shopkeeper must then see the refusal and
 * nothing may be sent. The values are written by hand.
 */
const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";
const REFUSAL =
  "Os dados da devolução não passaram na validação final. Revise as quantidades, o motivo e a observação.";

const rows = returnTableRows(
  [
    {
      availableToReturn: 3,
      position: 0,
      restockedQuantity: 0,
      returnedQuantity: 0,
      sold: 3,
    },
  ],
  new Map([[0, "Camiseta — Azul"]])
);

function confirmingWithNote(note: string): ReturnState {
  const started = openReturn(initialReturnState(), rows);
  const edited = editReturnNote(
    editReturnReason(editReturned(started, 0, "2"), "defective"),
    note
  );
  return reviewReturn(edited);
}

const newId = () => "00000000-0000-4000-8000-000000000001";

function prepare(state: ReturnState, createId: () => string) {
  return prepareReturnSubmission({ createId, organizationId, saleId, state });
}

describe("the final check before sending a return", () => {
  it("sends a plain note", () => {
    const state = confirmingWithNote("Veio com defeito");
    expect(state.step).toBe("confirming");

    const prepared = prepare(state, newId);

    expect(prepared.ok).toBe(true);
  });

  it.each([
    ["a NUL character", "defeito\u0000 no zíper"],
    ["a lone surrogate", "defeito \ud800 no zíper"],
  ])("refuses a note with %s and sends nothing", (_name, note) => {
    const state = confirmingWithNote(note);
    expect(state.step).toBe("confirming");

    const prepared = prepare(state, newId);

    expect(prepared.ok).toBe(false);
    expect(prepared).not.toHaveProperty("request");
    expect(prepared.state.submission).toEqual({
      failure: {
        discardAttempt: false,
        message: REFUSAL,
        reason: null,
        reloadDetail: false,
        unknownOutcome: false,
      },
      phase: "failed",
    });
    expect(prepared.state.step).toBe("confirming");
    expect(prepared.state.attempt).toBeNull();
    expect(isReturnLocked(prepared.state)).toBe(false);
  });

  it.each([
    ["a NUL character", "defeito\u0000 no zíper"],
    ["a lone surrogate", "defeito \ud800 no zíper"],
  ])(
    "keeps an existing attempt when it refuses a note with %s",
    (_name, note) => {
      const first = prepare(confirmingWithNote("Veio com defeito"), newId);
      expect(first.ok).toBe(true);
      const failed = returnFailed(first.state, { code: "CONFLICT" });
      expect(failed.attempt).not.toBeNull();
      const state = reviewReturn(editReturnNote(failed, note));
      expect(state.step).toBe("confirming");
      expect(state.attempt).toEqual(failed.attempt);

      const prepared = prepare(
        state,
        () => "00000000-0000-4000-8000-000000000002"
      );

      expect(prepared.ok).toBe(false);
      expect(prepared).not.toHaveProperty("request");
      expect(prepared.state.submission).toMatchObject({
        failure: { discardAttempt: false, message: REFUSAL },
        phase: "failed",
      });
      expect(prepared.state.step).toBe("confirming");
      expect(prepared.state.attempt).toEqual(failed.attempt);
      expect(prepared.state.attempt?.commandId).toBe(
        "00000000-0000-4000-8000-000000000001"
      );
      expect(isReturnLocked(prepared.state)).toBe(false);
    }
  );
});
