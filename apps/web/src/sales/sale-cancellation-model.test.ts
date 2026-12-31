import { MAX_CANCELLATION_NOTE_CODE_POINTS } from "@polaris/domain/sales/sale-cancellation";
import { describe, expect, it } from "vitest";
import { helpTipTextProblem } from "@/ui/help-tip-text";
import { ATTEMPT_REUSED_TEXT } from "../lib/attempt-reused-text";
import {
  backToCancelEditing,
  CANCELLATION_EXPLANATION,
  CANCELLATION_HELP,
  type CancelSaleResult,
  type CancelState,
  cancelDiscardCancel,
  cancelFailed,
  cancellationReasonLabel,
  cancelSubmitLabel,
  cancelSuccessMessage,
  discardLockedCancel,
  editCancelNote,
  editCancelReason,
  initialCancelState,
  isCancelDraftChanged,
  isCancelLocked,
  mapCancelError,
  noteCounterText,
  openCancel,
  prepareCancelSubmission,
  requestDiscardCancel,
  reviewCancel,
  validateCancelDraft,
  visibleCancelErrors,
} from "./sale-cancellation-model";

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";

function sequentialIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  };
}

function confirming(
  reason: Parameters<typeof editCancelReason>[1] = "",
  note = ""
): CancelState {
  let state = openCancel(initialCancelState());
  state = editCancelReason(state, reason);
  state = editCancelNote(state, note);
  return reviewCancel(state);
}

function prepare(state: CancelState, createId = sequentialIds()) {
  return prepareCancelSubmission({ createId, organizationId, saleId, state });
}

function submitting(state: CancelState, createId = sequentialIds()) {
  const prepared = prepare(state, createId);
  if (!prepared.ok) {
    throw new Error("expected a prepared cancellation");
  }
  return prepared;
}

const result = (replayed: boolean): CancelSaleResult => ({
  cancellation: {
    cancelledAt: "2026-05-02T12:00:00.000Z",
    cancelledBy: "user_1",
    commandId: "00000000-0000-4000-8000-000000000001",
    id: "88888888-8888-4888-8888-888888888888",
    reasonCode: null,
    reasonNote: null,
    saleId,
  },
  replayed,
  restocked: [
    {
      position: 0,
      quantity: 2,
      variantId: "22222222-2222-4222-8222-222222222222",
    },
    {
      position: 1,
      quantity: 1,
      variantId: "33333333-3333-4333-8333-333333333333",
    },
  ],
});

describe("reason and note validation", () => {
  it("accepts no reason at all", () => {
    expect(validateCancelDraft({ reasonCode: "", reasonNote: "" })).toEqual({
      errors: {},
      input: { reasonCode: null, reasonNote: null },
    });
  });

  it("accepts a classified reason with or without a note, trimming it", () => {
    expect(
      validateCancelDraft({ reasonCode: "entry_error", reasonNote: "" }).input
    ).toEqual({ reasonCode: "entry_error", reasonNote: null });
    expect(
      validateCancelDraft({
        reasonCode: "customer_request",
        reasonNote: "  Desistiu na loja  ",
      }).input
    ).toEqual({
      reasonCode: "customer_request",
      reasonNote: "Desistiu na loja",
    });
  });

  it("requires a note only for Outro", () => {
    const other = validateCancelDraft({
      reasonCode: "other",
      reasonNote: "  ",
    });
    expect(other.input).toBeNull();
    expect(other.errors.note).toBe("Descreva o motivo em “Outro”.");
    expect(
      validateCancelDraft({ reasonCode: "other", reasonNote: "Troca de loja" })
        .input
    ).toEqual({ reasonCode: "other", reasonNote: "Troca de loja" });
  });

  it("does not allow a note without a reason", () => {
    const draft = validateCancelDraft({ reasonCode: "", reasonNote: "texto" });
    expect(draft.input).toBeNull();
    expect(draft.errors.reason).toContain("Escolha um motivo");
  });

  it("limits the note to 500 code points, counting emoji as one", () => {
    const ok = "😀".repeat(500);
    expect(
      validateCancelDraft({ reasonCode: "other", reasonNote: ok }).input
    ).not.toBeNull();
    const tooLong = validateCancelDraft({
      reasonCode: "other",
      reasonNote: `${ok}x`,
    });
    expect(tooLong.input).toBeNull();
    expect(tooLong.errors.note).toContain("500");
    expect(noteCounterText({ reasonCode: "other", reasonNote: ok })).toBe(
      "500/500"
    );
  });

  it("labels the stored reasons", () => {
    expect(cancellationReasonLabel("customer_request")).toBe(
      "Cliente desistiu"
    );
    expect(cancellationReasonLabel("entry_error")).toBe("Erro de lançamento");
    expect(cancellationReasonLabel("payment_issue")).toBe(
      "Problema no pagamento"
    );
    expect(cancellationReasonLabel("other")).toBe("Outro");
    expect(cancellationReasonLabel(null)).toBe("Sem motivo informado");
  });

  it("says in one line that the sale is marked, stock returns and it is final", () => {
    expect(CANCELLATION_EXPLANATION).toBe(
      "A venda fica marcada como cancelada e o estoque volta. Não dá para desfazer."
    );
  });

  it("keeps the detail in a help text that fits the limits of one", () => {
    expect(CANCELLATION_HELP).toContain("preservados");
    expect(CANCELLATION_HELP).toContain("exceto produto removido");
    expect(helpTipTextProblem(CANCELLATION_HELP)).toBeNull();
  });
});

describe("two-step flow", () => {
  it("starts closed and opens into the editing step", () => {
    const state = initialCancelState();
    expect(state.step).toBe("closed");
    expect(openCancel(state).step).toBe("editing");
  });

  it("clears the note when the reason is cleared", () => {
    let state = openCancel(initialCancelState());
    state = editCancelReason(state, "other");
    state = editCancelNote(state, "algo");
    expect(state.draft.reasonNote).toBe("algo");
    state = editCancelReason(state, "");
    expect(state.draft).toEqual({ reasonCode: "", reasonNote: "" });
  });

  it("blocks the review for an invalid draft and shows the required error only afterwards", () => {
    let state = editCancelReason(openCancel(initialCancelState()), "other");
    expect(visibleCancelErrors(state)).toEqual({});
    state = reviewCancel(state);
    expect(state.step).toBe("editing");
    expect(visibleCancelErrors(state).note).toBe(
      "Descreva o motivo em “Outro”."
    );
  });

  it("shows a too-long note immediately", () => {
    let state = editCancelReason(openCancel(initialCancelState()), "other");
    state = editCancelNote(state, "x".repeat(501));
    expect(visibleCancelErrors(state).note).toContain("500");
  });

  it("moves to the confirmation step and back", () => {
    const state = confirming("payment_issue", "estorno");
    expect(state.step).toBe("confirming");
    expect(editCancelNote(state, "mudou")).toBe(state);
    const back = backToCancelEditing(state);
    expect(back.step).toBe("editing");
  });
});

describe("submission and idempotency", () => {
  it("builds one cancel request with the version 1 command", () => {
    const prepared = submitting(confirming("customer_request", "  nota "));
    expect(prepared.request).toEqual({
      commandId: "00000000-0000-4000-8000-000000000001",
      commandVersion: 1,
      organizationId,
      reasonCode: "customer_request",
      reasonNote: "nota",
      saleId,
    });
    expect(prepared.state.submission).toEqual({ phase: "submitting" });
    expect(cancelSubmitLabel(prepared.state)).toBe("Cancelando…");
  });

  it("sends no reason or note when none was informed", () => {
    expect(submitting(confirming()).request).toMatchObject({
      reasonCode: null,
      reasonNote: null,
    });
  });

  it("refuses to submit from the editing step", () => {
    const editing = openCancel(initialCancelState());
    expect(prepare(editing).ok).toBe(false);
  });

  it("guards against a double submit", () => {
    const first = submitting(confirming("entry_error"));
    const second = prepare(first.state);
    expect(second.ok).toBe(false);
    expect(second.state).toBe(first.state);
  });

  it("keeps the same command ID for an identical retry after a definite failure", () => {
    const ids = sequentialIds();
    const first = submitting(confirming("entry_error"), ids);
    const failed = cancelFailed(first.state, { code: "CONFLICT" });
    expect(failed.submission.phase).toBe("failed");
    expect(failed.step).toBe("editing");
    const again = submitting(reviewCancel(failed), ids);
    expect(again.request.commandId).toBe(first.request.commandId);
  });

  it("creates a fresh command ID after any edit of reason or note", () => {
    const ids = sequentialIds();
    const first = submitting(confirming("entry_error", "a"), ids);
    const failed = cancelFailed(first.state, { code: "BAD_REQUEST" });
    const edited = reviewCancel(editCancelNote(failed, "b"));
    expect(submitting(edited, ids).request.commandId).not.toBe(
      first.request.commandId
    );
    const reasonEdited = reviewCancel(
      editCancelReason(failed, "payment_issue")
    );
    expect(submitting(reasonEdited, ids).request.commandId).not.toBe(
      first.request.commandId
    );
  });

  it("drops the attempt after a command conflict so the next confirm is fresh", () => {
    const ids = sequentialIds();
    const first = submitting(confirming("entry_error"), ids);
    const failed = cancelFailed(first.state, {
      code: "CONFLICT",
      data: { reason: "sale_cancellation_command_conflict" },
    });
    expect(failed.attempt).toBeNull();
    expect(failed.submission).toMatchObject({
      failure: { message: ATTEMPT_REUSED_TEXT },
      phase: "failed",
    });
    expect(submitting(reviewCancel(failed), ids).request.commandId).not.toBe(
      first.request.commandId
    );
  });

  it("reports the replay in these exact words", () => {
    expect(cancelSuccessMessage(result(true), 2)).toBe(
      "Esta venda já havia sido cancelada com este mesmo pedido. Nada foi duplicado."
    );
  });
});

describe("success message says what went back to stock", () => {
  const withRestocked = (count: number): CancelSaleResult => ({
    ...result(false),
    restocked: result(false)
      .restocked.concat(
        Array.from({ length: 3 }, (_, index) => ({
          position: index + 2,
          quantity: 1,
          variantId: "44444444-4444-4444-8444-444444444444",
        }))
      )
      .slice(0, count),
  });

  it("keeps the item-by-item sentence when every item went back", () => {
    expect(cancelSuccessMessage(withRestocked(2), 2)).toBe(
      "Venda cancelada. O estoque foi devolvido item a item (2 itens). No Resultado, o valor sai na data da venda, não na de hoje."
    );
    expect(cancelSuccessMessage(withRestocked(1), 1)).toBe(
      "Venda cancelada. O estoque foi devolvido item a item (1 item). No Resultado, o valor sai na data da venda, não na de hoje."
    );
  });

  it("says nothing went back, and why, when no item has a movement", () => {
    const message = cancelSuccessMessage(withRestocked(0), 2);
    expect(message).toBe(
      "Venda cancelada. Nenhum item voltou ao estoque, porque os produtos desta venda foram removidos. No Resultado, o valor sai na data da venda, não na de hoje."
    );
    expect(message).not.toContain("0 itens");
    expect(message).not.toContain("item a item");
  });

  it("counts the items that went back out of the sale total", () => {
    expect(cancelSuccessMessage(withRestocked(2), 3)).toBe(
      "Venda cancelada. O estoque foi devolvido em 2 de 3 itens. Item de produto removido não volta ao estoque. No Resultado, o valor sai na data da venda, não na de hoje."
    );
    expect(cancelSuccessMessage(withRestocked(1), 3)).toBe(
      "Venda cancelada. O estoque foi devolvido em 1 de 3 itens. Item de produto removido não volta ao estoque. No Resultado, o valor sai na data da venda, não na de hoje."
    );
  });

  it("does not change the replay sentence", () => {
    expect(
      cancelSuccessMessage({ ...withRestocked(0), replayed: true }, 3)
    ).toBe(
      "Esta venda já havia sido cancelada com este mesmo pedido. Nada foi duplicado."
    );
  });
});

describe("error mapping", () => {
  it("maps an already cancelled sale and asks to reload the detail", () => {
    const failure = mapCancelError({
      code: "CONFLICT",
      data: { reason: "sale_already_cancelled" },
    });
    expect(failure.message).toContain("já foi cancelada");
    expect(failure.reloadDetail).toBe(true);
    expect(failure.unknownOutcome).toBe(false);
  });

  it("explains that a sale with returns cannot be cancelled and reloads the detail", () => {
    const failure = mapCancelError({
      code: "CONFLICT",
      data: { reason: "sale_has_returns" },
    });
    expect(failure.message).toContain("já tem devoluções");
    expect(failure.message).toContain("não pode ser cancelada por inteiro");
    expect(failure.reloadDetail).toBe(true);
    expect(failure.unknownOutcome).toBe(false);
  });

  it("explains a removed product for both reasons", () => {
    for (const reason of ["sale_product_unavailable", "product_deleted"]) {
      const failure = mapCancelError({ code: "CONFLICT", data: { reason } });
      expect(failure.message, reason).toContain(
        "o estoque não pode ser devolvido"
      );
      expect(failure.reloadDetail, reason).toBe(false);
    }
  });

  it("maps a missing sale and an invalid cancellation", () => {
    expect(
      mapCancelError({ code: "NOT_FOUND", data: { reason: "sale_not_found" } })
        .message
    ).toContain("não foi encontrada");
    const invalid = mapCancelError({
      code: "BAD_REQUEST",
      data: { reason: "invalid_sale_cancellation" },
    });
    expect(invalid.message).toContain("“Outro” exige uma observação");
    expect(invalid.message).toBe(
      `O motivo ou a observação foram recusados. Revise: “Outro” exige uma observação, de até ${MAX_CANCELLATION_NOTE_CODE_POINTS} caracteres.`
    );
    expect(invalid.message).toContain("de até 500 caracteres");
    expect(invalid.reason).toBe("invalid_sale_cancellation");
  });

  it("falls back to generic per-code messages for a missing or unknown reason", () => {
    expect(mapCancelError({ code: "CONFLICT" }).message).toContain(
      "O estado da venda mudou"
    );
    expect(
      mapCancelError({ code: "CONFLICT", data: { reason: "novo" } }).message
    ).toContain("O estado da venda mudou");
    expect(mapCancelError({ code: "BAD_REQUEST" }).message).toContain(
      "recusou o pedido"
    );
    expect(mapCancelError({ code: "NOT_FOUND" }).reloadDetail).toBe(true);
  });

  it("uses the existing generic messages for authorization errors", () => {
    expect(mapCancelError({ code: "UNAUTHORIZED" }).message).toBe(
      "A alteração da venda não foi feita."
    );
    const forbidden = mapCancelError({
      code: "FORBIDDEN",
      data: { reason: "sale_already_cancelled" },
    });
    expect(forbidden.message).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
    expect(forbidden.reason).toBeNull();
  });

  it("treats network, 5xx, unknown and 4xx outside the definitive codes as an unknown outcome", () => {
    for (const error of [
      new TypeError("Failed to fetch"),
      { code: "SERVICE_UNAVAILABLE" },
      { code: "INTERNAL_SERVER_ERROR" },
      { code: "TOO_MANY_REQUESTS" },
      new Error("boom"),
    ]) {
      const failure = mapCancelError(error);
      expect(failure.unknownOutcome).toBe(true);
      expect(failure.message).toBe(
        "Não foi possível confirmar se o cancelamento foi registrado. O cancelamento ficou bloqueado para edição. Use “Tentar novamente”: o mesmo pedido é reenviado e o Polaris não cancela nem devolve o estoque duas vezes."
      );
    }
  });
});

describe("unknown-outcome lock", () => {
  const locked = () =>
    cancelFailed(
      submitting(confirming("entry_error")).state,
      new TypeError("x")
    );

  it("locks on network, 5xx, unknown failures and 4xx outside the definitive codes", () => {
    expect(locked().submission.phase).toBe("locked");
    expect(isCancelLocked(locked())).toBe(true);
    expect(cancelSubmitLabel(locked())).toBe("Tentar novamente");
    const tooManyRequests = cancelFailed(submitting(confirming()).state, {
      code: "TOO_MANY_REQUESTS",
    });
    expect(tooManyRequests.submission.phase).toBe("locked");
    expect(isCancelLocked(tooManyRequests)).toBe(true);
    for (const error of [
      { code: "CONFLICT", data: { reason: "sale_already_cancelled" } },
      { code: "BAD_REQUEST" },
      { code: "FORBIDDEN" },
    ]) {
      const failed = cancelFailed(submitting(confirming()).state, error);
      expect(failed.submission.phase).toBe("failed");
      expect(isCancelLocked(failed)).toBe(false);
    }
  });

  it("rejects edits and navigation while locked", () => {
    const state = locked();
    expect(editCancelNote(state, "x")).toBe(state);
    expect(editCancelReason(state, "other")).toBe(state);
    expect(backToCancelEditing(state)).toBe(state);
    expect(reviewCancel(state)).toBe(state);
  });

  it("retries a locked attempt with the same command ID", () => {
    const ids = sequentialIds();
    const first = submitting(confirming("entry_error", "x"), ids);
    const state = cancelFailed(first.state, new TypeError("x"));
    const retry = prepare(state, ids);
    expect(retry.ok && retry.request).toEqual(first.request);
    expect(retry.state.submission).toEqual({ phase: "submitting" });
  });

  it("needs an explicit second step to discard, then resets", () => {
    const state = locked();
    expect(discardLockedCancel(state)).toBeNull();
    const asked = requestDiscardCancel(state);
    expect(asked.submission).toMatchObject({ confirmingDiscard: true });
    expect(isCancelLocked(asked)).toBe(true);
    expect(discardLockedCancel(cancelDiscardCancel(asked))).toBeNull();
    expect(discardLockedCancel(asked)).toEqual(initialCancelState());
    expect(discardLockedCancel(initialCancelState())).toBeNull();
  });

  it("locks again when the retry also has an unknown outcome", () => {
    const retrying = prepare(locked());
    expect(retrying.ok).toBe(true);
    expect(
      cancelFailed(retrying.state, { code: "GATEWAY_TIMEOUT" }).submission.phase
    ).toBe("locked");
  });
});

describe("isCancelDraftChanged (the sign that the session notice warns about)", () => {
  it("does not count a closed panel, or one opened and left empty", () => {
    expect(isCancelDraftChanged(initialCancelState())).toBe(false);
    expect(isCancelDraftChanged(openCancel(initialCancelState()))).toBe(false);
  });

  it("counts a chosen reason or a typed note", () => {
    const opened = openCancel(initialCancelState());
    expect(isCancelDraftChanged(editCancelReason(opened, "other"))).toBe(true);
    expect(
      isCancelDraftChanged(
        editCancelNote(editCancelReason(opened, "other"), "cliente desistiu")
      )
    ).toBe(true);
  });
});
