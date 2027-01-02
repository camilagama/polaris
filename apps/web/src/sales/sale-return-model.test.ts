import { describe, expect, it } from "vitest";
import { ATTEMPT_REUSED_TEXT } from "../lib/attempt-reused-text";
import {
  backToReturnEditing,
  cancelDiscardReturn,
  discardLockedReturn,
  editRestocked,
  editReturned,
  editReturnNote,
  editReturnReason,
  initialReturnState,
  isReturnDraftChanged,
  isReturnLocked,
  mapReturnError,
  openReturn,
  prepareReturnSubmission,
  RETURN_EXPLANATION,
  RETURN_HELP,
  type ReturnDraft,
  type ReturnSaleResult,
  type ReturnState,
  requestDiscardReturn,
  returnFailed,
  returnPanelKey,
  returnReasonLabel,
  returnReview,
  returnSubmitLabel,
  returnSuccessMessage,
  returnTableRows,
  reviewReturn,
  totalAvailable,
  validateReturnDraft,
  visibleReturnErrors,
} from "./sale-return-model";

const organizationId = "org_1";
const saleId = "77777777-7777-4777-8777-777777777777";

function sequentialIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `00000000-0000-4000-8000-${String(next).padStart(12, "0")}`;
  };
}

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

/** Returns 2 of the camiseta; restocked follows it until edited. */
function ready(overrides: (state: ReturnState) => ReturnState = (s) => s) {
  return overrides(editReturned(editing(), 0, "2"));
}

function confirming(overrides: (state: ReturnState) => ReturnState = (s) => s) {
  return reviewReturn(ready(overrides));
}

function prepare(state: ReturnState, createId = sequentialIds()) {
  return prepareReturnSubmission({ createId, organizationId, saleId, state });
}

function submitting(state: ReturnState, createId = sequentialIds()) {
  const prepared = prepare(state, createId);
  if (!prepared.ok) {
    throw new Error("expected a prepared return");
  }
  return prepared;
}

const result = (replayed: boolean): ReturnSaleResult => ({
  lines: [
    { position: 0, restockedQuantity: 1, returnedQuantity: 2 },
    { position: 2, restockedQuantity: 1, returnedQuantity: 1 },
  ],
  replayed,
  saleReturn: {
    commandId: "00000000-0000-4000-8000-000000000001",
    id: "88888888-8888-4888-8888-888888888888",
    reasonCode: null,
    reasonNote: null,
    returnedAt: "2026-05-02T12:00:00.000Z",
    returnedBy: "user_1",
    saleId,
  },
});

function draftOf(state: ReturnState): ReturnDraft {
  return state.draft;
}

describe("what can still be returned", () => {
  it("builds one row per sold item with labels, in position order", () => {
    expect(rows.map((row) => row.label)).toEqual([
      "Camiseta — Azul",
      "Boné",
      "Item 3",
    ]);
    expect(rows[0]).toMatchObject({
      available: 2,
      restocked: 1,
      returned: 1,
      sold: 3,
    });
    expect(totalAvailable(rows)).toBe(6);
    expect(totalAvailable([])).toBe(0);
  });

  it("changes the panel key when availability changes", () => {
    const before = returnPanelKey(rows);
    const after = returnPanelKey(
      rows.map((row) => (row.position === 0 ? { ...row, available: 1 } : row))
    );
    expect(before).not.toBe(after);
  });

  it("explains that no refund is processed and the sale is kept", () => {
    expect(RETURN_HELP).toContain("não muda");
    expect(RETURN_EXPLANATION).toContain("Volta ao estoque");
    expect(RETURN_EXPLANATION).toContain("não faz reembolso");
    expect(returnReasonLabel("defective")).toBe("Item com defeito");
    expect(returnReasonLabel("wrong_item")).toBe("Item errado");
    expect(returnReasonLabel("customer_request")).toBe("Cliente desistiu");
    expect(returnReasonLabel("other")).toBe("Outro");
    expect(returnReasonLabel(null)).toBe("Sem motivo informado");
  });
});

describe("opening and editing", () => {
  it("opens with a blank line only for items with units available", () => {
    const state = editing();
    expect(state.step).toBe("editing");
    expect(draftOf(state).lines.map((line) => line.position)).toEqual([0, 2]);
    expect(draftOf(state).lines[0]).toMatchObject({
      available: 2,
      restocked: "",
      returned: "",
    });
  });

  it("makes restocked follow returned until the operator edits it", () => {
    let state = editReturned(editing(), 0, "2");
    expect(draftOf(state).lines[0]).toMatchObject({
      restocked: "2",
      returned: "2",
    });
    state = editRestocked(state, 0, "1");
    state = editReturned(state, 0, "1");
    expect(draftOf(state).lines[0]).toMatchObject({
      restocked: "1",
      restockedTouched: true,
      returned: "1",
    });
  });

  it("drops the untouched restocked to 0 when the item is marked defective", () => {
    const state = editReturnReason(
      editReturned(editing(), 0, "2"),
      "defective"
    );
    expect(draftOf(state).lines[0]).toMatchObject({
      restocked: "0",
      restockedTouched: false,
      returned: "2",
    });
  });

  it("keeps the restocked at 0 when the defective reason comes before the quantity", () => {
    let state = editReturnReason(editing(), "defective");
    for (const text of ["1", "2"]) {
      state = editReturned(state, 0, text);
      expect(draftOf(state).lines[0]).toMatchObject({
        restocked: "0",
        restockedTouched: false,
        returned: text,
      });
    }
  });

  it("copies the returned quantity again under any other reason, or none", () => {
    const defective = editReturnReason(
      editReturned(editing(), 0, "2"),
      "defective"
    );
    for (const reason of [
      "customer_request",
      "wrong_item",
      "other",
      "",
    ] as const) {
      const state = editReturnReason(defective, reason);
      expect(draftOf(state).lines[0]?.restocked, reason).toBe("2");
      expect(
        draftOf(editReturned(state, 0, "1")).lines[0]?.restocked,
        reason
      ).toBe("1");
    }
  });

  it("never changes a restocked the operator filled, whatever the reason", () => {
    let state = editRestocked(editReturned(editing(), 0, "2"), 0, "1");
    for (const reason of ["defective", "other", ""] as const) {
      state = editReturnReason(state, reason);
      expect(draftOf(state).lines[0]?.restocked, reason).toBe("1");
    }
  });

  it("changes only the untouched line when two lines differ", () => {
    let state = editReturned(editing(), 0, "2");
    state = editRestocked(editReturned(state, 2, "3"), 2, "3");
    state = editReturnReason(state, "defective");
    expect(draftOf(state).lines.map((line) => line.restocked)).toEqual([
      "0",
      "3",
    ]);
  });

  it("leaves a line with no returned quantity blank under the defective reason", () => {
    const chosen = editReturnReason(
      editReturned(editing(), 0, "1"),
      "defective"
    );
    expect(draftOf(chosen).lines[1]).toMatchObject({
      restocked: "",
      returned: "",
    });
    for (const text of ["", "  "]) {
      const erased = editReturned(chosen, 0, text);
      expect(draftOf(erased).lines[0]?.restocked).toBe(text);
      const validated = validateReturnDraft(draftOf(erased));
      expect(validated.errors.lines).toEqual({});
    }
  });

  it("clears the note with the reason and ignores edits outside the editing step", () => {
    let state = editReturnReason(ready(), "other");
    state = editReturnNote(state, "algo");
    expect(draftOf(state).reasonNote).toBe("algo");
    expect(draftOf(editReturnReason(state, "")).reasonNote).toBe("");
    const closed = initialReturnState();
    expect(editReturned(closed, 0, "1")).toBe(closed);
    const review = confirming();
    expect(editReturned(review, 0, "1")).toBe(review);
    expect(backToReturnEditing(review).step).toBe("editing");
  });
});

describe("validation", () => {
  it("skips blank lines but needs at least one line", () => {
    const empty = validateReturnDraft(draftOf(editing()));
    expect(empty.input).toBeNull();
    expect(empty.errors.items).toBe(
      "Informe a quantidade devolvida de pelo menos um item."
    );
    const one = validateReturnDraft(draftOf(ready()));
    expect(one.input?.items).toEqual([
      { position: 0, restockedQuantity: 2, returnedQuantity: 2 },
    ]);
  });

  it("keeps returned between 1 and what is available", () => {
    for (const text of ["0", "3", "-1", "1.5", "abc"]) {
      const validated = validateReturnDraft(
        draftOf(editReturned(editing(), 0, text))
      );
      expect(validated.input, text).toBeNull();
      expect(validated.errors.lines[0]?.returned, text).toBe(
        "Informe de 1 a 2, sem vírgula."
      );
    }
  });

  it("says 'only one is left' when one unit can be returned", () => {
    const lastUnit = returnTableRows(
      [
        {
          availableToReturn: 1,
          position: 0,
          restockedQuantity: 0,
          returnedQuantity: 1,
          sold: 2,
        },
      ],
      new Map([[0, "Calça jeans — 42"]])
    );
    for (const text of ["0", "2", "1,5"]) {
      const validated = validateReturnDraft(
        draftOf(
          editReturned(openReturn(initialReturnState(), lastUnit), 0, text)
        )
      );
      expect(validated.errors.lines[0]?.returned, text).toBe(
        "Só resta 1 para devolver."
      );
    }
  });

  it("keeps restocked between 0 and the returned quantity", () => {
    const over = validateReturnDraft(
      draftOf(editRestocked(editReturned(editing(), 0, "2"), 0, "3"))
    );
    expect(over.input).toBeNull();
    expect(over.errors.lines[0]?.restocked).toBe(
      "Informe de 0 até o devolvido, sem vírgula."
    );
    const zero = validateReturnDraft(
      draftOf(editRestocked(editReturned(editing(), 0, "2"), 0, "0"))
    );
    expect(zero.input?.items[0]).toMatchObject({ restockedQuantity: 0 });
    const blank = validateReturnDraft(
      draftOf(editRestocked(editReturned(editing(), 0, "2"), 0, ""))
    );
    expect(blank.errors.lines[0]?.restocked).toContain("0 se nenhum");
  });

  it("returns some units to stock and keeps one out (damaged)", () => {
    const state = editRestocked(editReturned(editing(), 0, "2"), 0, "1");
    expect(validateReturnDraft(draftOf(state)).input?.items).toEqual([
      { position: 0, restockedQuantity: 1, returnedQuantity: 2 },
    ]);
  });

  it("asks for the returned quantity when only restocked was filled", () => {
    const validated = validateReturnDraft(
      draftOf(editRestocked(editing(), 0, "1"))
    );
    expect(validated.errors.lines[0]?.returned).toBe(
      "Informe quantos foram devolvidos."
    );
  });

  it("applies the reason and note rules", () => {
    const other = validateReturnDraft(
      draftOf(editReturnReason(ready(), "other"))
    );
    expect(other.input).toBeNull();
    expect(other.errors.note).toBe("Descreva o motivo em “Outro”.");
    const defective = validateReturnDraft(
      draftOf(
        editReturnNote(editReturnReason(ready(), "defective"), "  rasgada ")
      )
    );
    expect(defective.input).toMatchObject({
      reasonCode: "defective",
      reasonNote: "rasgada",
    });
    const tooLong = validateReturnDraft({
      ...draftOf(ready()),
      reasonCode: "other",
      reasonNote: "x".repeat(501),
    });
    expect(tooLong.errors.note).toContain("500");
    const noReason = validateReturnDraft({
      ...draftOf(ready()),
      reasonNote: "texto",
    });
    expect(noReason.errors.reason).toContain("Escolha um motivo");
  });

  it("shows errors only after a review attempt, except a too-long note", () => {
    const blocked = reviewReturn(editing());
    expect(blocked.step).toBe("editing");
    expect(visibleReturnErrors(editing())).toEqual({ lines: {} });
    expect(visibleReturnErrors(blocked).items).toContain("pelo menos um item");
    const long = editReturnNote(
      editReturnReason(editing(), "other"),
      "x".repeat(501)
    );
    expect(visibleReturnErrors(long).note).toContain("500");
  });
});

describe("confirmation step", () => {
  it("writes the total in the singular for one unit and keeps the refund note out of it", () => {
    const state = confirming((s) =>
      editReturned(editRestocked(s, 0, "1"), 0, "1")
    );
    expect(returnReview(state)?.totalsText).toBe(
      "Total: 1\u00a0devolvida · 1\u00a0volta ao estoque."
    );
  });

  it("ends the total at the stock when every returned unit goes back, in the plural", () => {
    const state = confirming((s) =>
      editReturned(editRestocked(s, 0, "2"), 0, "2")
    );
    expect(returnReview(state)?.totalsText).toBe(
      "Total: 2\u00a0devolvidas · 2\u00a0voltam ao estoque."
    );
  });

  it("summarizes per item and the stock effect, with no refund", () => {
    const state = confirming((s) => editRestocked(s, 0, "1"));
    expect(state.step).toBe("confirming");
    const review = returnReview(state);
    expect(review?.lines[0]?.text).toBe(
      "Camiseta — Azul: 2\u00a0devolvidas, 1\u00a0volta ao estoque"
    );
    expect(review?.totalsText).toBe(
      "Total: 2\u00a0devolvidas · 1\u00a0volta ao estoque · 1\u00a0não volta (por exemplo, com defeito)."
    );
    expect(review?.totalsText).not.toContain("reembolso");
    expect(review?.reasonText).toBe("Sem motivo informado");
    expect(returnReview(editing())).toBeNull();
  });

  it("writes the success notice and the item line in the singular for one unit", () => {
    const message = returnSuccessMessage({
      ...result(false),
      lines: [{ position: 0, restockedQuantity: 1, returnedQuantity: 1 }],
    });
    expect(message).toBe(
      "Devolução registrada: 1\u00a0unidade no total; 1\u00a0voltou ao estoque. O Polaris não processou nenhum reembolso. No Resultado, o valor sai na data da venda, não na de hoje."
    );
    const state = confirming((s) =>
      editReturned(editRestocked(s, 0, "1"), 0, "1")
    );
    expect(returnReview(state)?.lines[0]?.text).toBe(
      "Camiseta — Azul: 1\u00a0devolvida, 1\u00a0volta ao estoque"
    );
  });

  it("says none went back to stock in the success notice and in the total when zero return", () => {
    const message = returnSuccessMessage({
      ...result(false),
      lines: [{ position: 0, restockedQuantity: 0, returnedQuantity: 1 }],
    });
    expect(message).toBe(
      "Devolução registrada: 1\u00a0unidade no total; nenhuma voltou ao estoque. O Polaris não processou nenhum reembolso. No Resultado, o valor sai na data da venda, não na de hoje."
    );
    const state = confirming((s) =>
      editReturned(editRestocked(s, 0, "0"), 0, "1")
    );
    const review = returnReview(state);
    expect(review?.totalsText).toBe(
      "Total: 1\u00a0devolvida · nenhuma volta ao estoque · 1\u00a0não volta (por exemplo, com defeito)."
    );
    expect(review?.lines[0]?.text).toBe(
      "Camiseta — Azul: 1\u00a0devolvida, nenhuma volta ao estoque"
    );
  });

  it("keeps the singular and plural of the item line when some go back to stock", () => {
    const two = returnReview(
      confirming((s) => editReturned(editRestocked(s, 0, "2"), 0, "2"))
    );
    expect(two?.lines[0]?.text).toBe(
      "Camiseta — Azul: 2\u00a0devolvidas, 2\u00a0voltam ao estoque"
    );
    const one = returnReview(
      confirming((s) => editReturned(editRestocked(s, 0, "1"), 0, "2"))
    );
    expect(one?.lines[0]?.text).toBe(
      "Camiseta — Azul: 2\u00a0devolvidas, 1\u00a0volta ao estoque"
    );
  });
});

describe("quantities of 1.234 or more", () => {
  const bigRows = returnTableRows(
    [
      {
        availableToReturn: 1234,
        position: 0,
        restockedQuantity: 0,
        returnedQuantity: 0,
        sold: 1234,
      },
    ],
    new Map([[0, "Camiseta — Azul"]])
  );

  it("writes the range error with a dot for thousands", () => {
    const validated = validateReturnDraft(
      draftOf(editReturned(openReturn(initialReturnState(), bigRows), 0, "0"))
    );
    expect(validated.errors.lines[0]?.returned).toBe(
      "Informe de 1 a 1.234, sem vírgula."
    );
  });

  it("writes the confirmation step with a dot for thousands", () => {
    const state = reviewReturn(
      editRestocked(
        editReturned(openReturn(initialReturnState(), bigRows), 0, "1234"),
        0,
        "1200"
      )
    );
    const review = returnReview(state);
    expect(review?.lines[0]?.text).toBe(
      "Camiseta — Azul: 1.234\u00a0devolvidas, 1.200\u00a0voltam ao estoque"
    );
    expect(review?.totalsText).toContain(
      "Total: 1.234\u00a0devolvidas · 1.200\u00a0voltam ao estoque · 34\u00a0não voltam"
    );
  });

  it("writes the success notice with a dot for thousands", () => {
    const message = returnSuccessMessage({
      ...result(false),
      lines: [{ position: 0, restockedQuantity: 1200, returnedQuantity: 1234 }],
    });
    expect(message).toContain("1.234\u00a0unidades no total");
    expect(message).toContain("1.200\u00a0voltaram ao estoque");
  });
});

describe("submission and idempotency", () => {
  it("builds one return request with the version 1 command", () => {
    const prepared = submitting(
      confirming((s) => editReturnReason(editReturnNote(s, ""), "wrong_item"))
    );
    expect(prepared.request).toEqual({
      commandId: "00000000-0000-4000-8000-000000000001",
      commandVersion: 1,
      items: [{ position: 0, restockedQuantity: 2, returnedQuantity: 2 }],
      organizationId,
      reasonCode: "wrong_item",
      reasonNote: null,
      saleId,
    });
    expect(prepared.state.submission).toEqual({ phase: "submitting" });
    expect(returnSubmitLabel(prepared.state)).toBe("Registrando devolução…");
  });

  it("refuses to submit from the editing step and guards a double submit", () => {
    expect(prepare(ready()).ok).toBe(false);
    const first = submitting(confirming());
    const second = prepare(first.state);
    expect(second.ok).toBe(false);
    expect(second.state).toBe(first.state);
  });

  it("keeps the command ID for an identical retry after a definite failure", () => {
    const ids = sequentialIds();
    const first = submitting(confirming(), ids);
    const failed = returnFailed(first.state, { code: "CONFLICT" });
    expect(failed.submission.phase).toBe("failed");
    expect(failed.step).toBe("editing");
    const again = submitting(reviewReturn(failed), ids);
    expect(again.request.commandId).toBe(first.request.commandId);
  });

  it("creates a fresh command ID after any edit", () => {
    const ids = sequentialIds();
    const first = submitting(confirming(), ids);
    const failed = returnFailed(first.state, { code: "BAD_REQUEST" });
    for (const edit of [
      (s: ReturnState) => editReturned(s, 0, "1"),
      (s: ReturnState) => editRestocked(s, 0, "0"),
      (s: ReturnState) => editReturnReason(s, "defective"),
    ]) {
      const next = submitting(reviewReturn(edit(failed)), ids);
      expect(next.request.commandId).not.toBe(first.request.commandId);
    }
  });

  it("drops the attempt after a command conflict", () => {
    const ids = sequentialIds();
    const first = submitting(confirming(), ids);
    const failed = returnFailed(first.state, {
      code: "CONFLICT",
      data: { reason: "sale_return_command_conflict" },
    });
    expect(failed.attempt).toBeNull();
    expect(failed.submission).toMatchObject({
      failure: { message: ATTEMPT_REUSED_TEXT },
      phase: "failed",
    });
    expect(submitting(reviewReturn(failed), ids).request.commandId).not.toBe(
      first.request.commandId
    );
  });

  it("reports success and replay", () => {
    expect(returnSuccessMessage(result(false))).toBe(
      "Devolução registrada: 3\u00a0unidades no total; 2\u00a0voltaram ao estoque. O Polaris não processou nenhum reembolso. No Resultado, o valor sai na data da venda, não na de hoje."
    );
    expect(returnSuccessMessage(result(true))).toBe(
      "Esta devolução já havia sido registrada com este mesmo pedido. Nada foi duplicado."
    );
  });
});

describe("error mapping", () => {
  it("reloads the detail when the quantity exceeds what is available", () => {
    const failure = mapReturnError({
      code: "CONFLICT",
      data: { reason: "sale_return_exceeds_available" },
    });
    expect(failure.message).toContain("acima do disponível para devolução");
    expect(failure.reloadDetail).toBe(true);
    expect(failure.unknownOutcome).toBe(false);
  });

  it("discards the attempt when the command ID collides with a stock movement", () => {
    const failure = mapReturnError({
      code: "CONFLICT",
      data: { reason: "stock_command_conflict" },
    });
    expect(failure.discardAttempt).toBe(true);
    expect(failure.unknownOutcome).toBe(false);
    expect(failure.message).toBe(
      "Esta tentativa já tinha sido usada em outra alteração de estoque. Uma nova tentativa será criada automaticamente; revise e confirme de novo."
    );
  });

  it("explains the stock limit without locking the attempt", () => {
    const failure = mapReturnError({
      code: "CONFLICT",
      data: { reason: "inventory_quantity_limit" },
    });
    expect(failure.message).toContain("limite");
    expect(failure.discardAttempt).toBeFalsy();
    expect(failure.unknownOutcome).toBe(false);
  });
  it("reloads when the sale was cancelled", () => {
    const failure = mapReturnError({
      code: "CONFLICT",
      data: { reason: "sale_not_returnable" },
    });
    expect(failure.message).toContain("cancelada");
    expect(failure.reloadDetail).toBe(true);
  });

  it("asks for a fresh attempt after a command conflict", () => {
    const failure = mapReturnError({
      code: "CONFLICT",
      data: { reason: "sale_return_command_conflict" },
    });
    expect(failure.discardAttempt).toBe(true);
  });

  it("explains a removed product and suggests restocking zero", () => {
    for (const reason of ["sale_product_unavailable", "product_deleted"]) {
      const failure = mapReturnError({ code: "CONFLICT", data: { reason } });
      expect(failure.message, reason).toContain("não podem voltar ao estoque");
      expect(failure.message, reason).toContain("Registre 0");
      expect(failure.reloadDetail, reason).toBe(false);
    }
  });

  it("maps invalid returns and a missing sale", () => {
    expect(
      mapReturnError({
        code: "BAD_REQUEST",
        data: { reason: "invalid_sale_return" },
      }).message
    ).toContain("A devolução foi recusada");
    expect(
      mapReturnError({
        code: "NOT_FOUND",
        data: { reason: "sale_not_found" },
      }).message
    ).toContain("não foi encontrada");
  });

  it("locks the attempt with a message that names Polaris, not the server", () => {
    expect(mapReturnError(new Error("boom")).message).toBe(
      "Não foi possível confirmar se a devolução foi registrada. A devolução ficou bloqueada para edição. Use “Tentar novamente”: o mesmo pedido é reenviado e o Polaris não registra nem devolve o estoque duas vezes."
    );
  });

  it("falls back to generic messages, and authorization stays generic", () => {
    expect(mapReturnError({ code: "CONFLICT" }).message).toContain(
      "O estado da venda mudou"
    );
    expect(
      mapReturnError({ code: "CONFLICT", data: { reason: "novo" } }).message
    ).toContain("O estado da venda mudou");
    expect(mapReturnError({ code: "FORBIDDEN" }).message).toBe(
      "Sua conta não tem acesso a esta loja ou a esta ação."
    );
  });
});

describe("unknown-outcome lock", () => {
  const locked = () =>
    returnFailed(submitting(confirming()).state, new TypeError("x"));

  it("locks on network, 5xx, unknown errors and 4xx outside the definitive codes", () => {
    for (const error of [
      new TypeError("Failed to fetch"),
      { code: "SERVICE_UNAVAILABLE" },
      { code: "TOO_MANY_REQUESTS" },
      new Error("boom"),
    ]) {
      const state = returnFailed(submitting(confirming()).state, error);
      expect(state.submission.phase).toBe("locked");
      expect(isReturnLocked(state)).toBe(true);
      expect(returnSubmitLabel(state)).toBe("Tentar novamente");
    }
    for (const error of [
      { code: "CONFLICT", data: { reason: "sale_not_returnable" } },
      { code: "BAD_REQUEST" },
      { code: "FORBIDDEN" },
    ]) {
      const state = returnFailed(submitting(confirming()).state, error);
      expect(state.submission.phase).toBe("failed");
      expect(isReturnLocked(state)).toBe(false);
    }
  });

  it("rejects edits and navigation while locked", () => {
    const state = locked();
    expect(editReturned(state, 0, "1")).toBe(state);
    expect(editRestocked(state, 0, "0")).toBe(state);
    expect(editReturnNote(state, "x")).toBe(state);
    expect(editReturnReason(state, "other")).toBe(state);
    expect(backToReturnEditing(state)).toBe(state);
    expect(reviewReturn(state)).toBe(state);
  });

  it("retries the locked attempt with the same command ID", () => {
    const ids = sequentialIds();
    const first = submitting(confirming(), ids);
    const state = returnFailed(first.state, new TypeError("x"));
    const retry = prepare(state, ids);
    expect(retry.ok && retry.request).toEqual(first.request);
    expect(retry.state.submission).toEqual({ phase: "submitting" });
  });

  it("needs an explicit second step to discard, then resets", () => {
    const state = locked();
    expect(discardLockedReturn(state)).toBeNull();
    const asked = requestDiscardReturn(state);
    expect(asked.submission).toMatchObject({ confirmingDiscard: true });
    expect(discardLockedReturn(cancelDiscardReturn(asked))).toBeNull();
    expect(discardLockedReturn(asked)).toEqual(initialReturnState());
    expect(discardLockedReturn(initialReturnState())).toBeNull();
  });
});

describe("isReturnDraftChanged (the sign that the session notice warns about)", () => {
  it("does not count a closed panel, or one opened with nothing put in", () => {
    expect(isReturnDraftChanged(initialReturnState())).toBe(false);
    expect(isReturnDraftChanged(editing())).toBe(false);
  });

  it("counts a returned quantity, a reason or a note", () => {
    expect(isReturnDraftChanged(editReturned(editing(), 0, "1"))).toBe(true);
    expect(isReturnDraftChanged(editReturnReason(editing(), "defective"))).toBe(
      true
    );
  });
});
