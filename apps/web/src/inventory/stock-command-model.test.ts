import { describe, expect, it } from "vitest";
import { ATTEMPT_REUSED_TEXT } from "../lib/attempt-reused-text";
import {
  backToStockEditing,
  canCloseStock,
  cancelDiscardStock,
  costSummaryText,
  costUnitsText,
  discardLockedStock,
  editStockField,
  firstInvalidStockField,
  isStockDraftChanged,
  isStockLocked,
  mapStockError,
  parseUnitCost,
  prepareStockSubmission,
  requestDiscardStock,
  retargetStock,
  reviewStock,
  type StockAction,
  type StockCommandState,
  type StockResult,
  startStockCommand,
  stepStockQuantity,
  stockActionBlock,
  stockAwaitsConnection,
  stockConfirmRoute,
  stockConsequence,
  stockFailed,
  stockFieldRefusal,
  stockSubmitLabel,
  stockSucceeded,
  stockSummary,
  validateStockDraft,
  visibleStockIssues,
  writeOffReasonLabel,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const variantId = "0199c2d0-0000-7000-8000-000000000002";
const today = "2026-10-13";
const COST_PATH_JARGON = /contagem|contar|valora/i;

const target: StockTarget = {
  archived: false,
  movingAverageCost: "10.000000",
  productName: "Camiseta Polaris",
  quantity: 5,
  variantId,
  variantText: "Azul / M",
  version: 3,
};

const unknownCostTarget: StockTarget = {
  ...target,
  movingAverageCost: null,
};

function ids() {
  let n = 0;
  return () => {
    n += 1;
    return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  };
}

function filled(
  action: StockAction,
  fields: Record<string, string>,
  forTarget: StockTarget = target
): StockCommandState {
  let state = startStockCommand(action, forTarget, today);
  for (const [field, value] of Object.entries(fields)) {
    state = editStockField(state, field as never, value);
  }
  return state;
}

const receiveFields = { quantity: "10", unitCost: "12,50" };
const countFields = { physicalQuantity: "7" };
const writeOffFields = { quantity: "2", reasonCode: "damaged" };

function confirming(state: StockCommandState): StockCommandState {
  const reviewed = reviewStock(state);
  expect(reviewed.step).toBe("confirming");
  return reviewed;
}

function issuesOf(state: StockCommandState) {
  return validateStockDraft(state.draft, state.target, state.today).issues;
}

const BALANCE_WORD = /saldo/i;
const AVERAGE_COST_WORDS = /custo médio/i;
const BALANCE_NUMBER = /\b15\b/;

describe("stepStockQuantity (the − and + of the quantity)", () => {
  it.each([
    ["5", 1, 1, "6"],
    ["5", -1, 1, "4"],
    ["", 1, 1, "1"],
    ["", -1, 0, null],
    ["1", -1, 1, null],
    ["1", -1, 0, "0"],
    ["0", -1, 0, null],
    ["0", 1, 0, "1"],
    ["1,5", 1, 1, null],
    ["abc", -1, 0, null],
    ["-3", 1, 0, null],
    ["2147483646", 1, 1, "2147483647"],
    ["2147483647", 1, 1, null],
    ["99999999999", -1, 1, null],
  ] as const)(
    "%j with step %i and minimum %i gives %j",
    (text, step, minimum, expected) => {
      expect(stepStockQuantity(text, step, minimum)).toBe(expected);
    }
  );
});

describe("parseUnitCost", () => {
  it.each([
    ["12,34", "12.34"],
    ["12.34", "12.34"],
    ["0", "0"],
    ["0,5", "0.5"],
    ["007", "7"],
    ["1,234567", "1.234567"],
    ["  3 ", "3"],
  ])("accepts %s as %s", (text, value) => {
    expect(parseUnitCost(text)).toEqual({ kind: "ok", value });
  });

  it.each([
    "1,2345678",
    "-1",
    "abc",
    "1,",
    ",5",
    "1e3",
    "1,234.50",
    "1.2.3",
    "12,3,4",
  ])("rejects %s", (text) => {
    expect(parseUnitCost(text).kind).toBe("invalid");
  });

  it.each(["1.234", "1.234.567"])(
    "names the thousands separator in %s",
    (text) => {
      expect(parseUnitCost(text).kind).toBe("thousands_separator");
    }
  );

  it("tells empty and too large apart", () => {
    expect(parseUnitCost("  ").kind).toBe("empty");
    expect(parseUnitCost("1".repeat(19)).kind).toBe("too_large");
    expect(parseUnitCost("1".repeat(18)).kind).toBe("ok");
  });
});

describe("receive validation", () => {
  it("accepts a quantity, a required unit cost and today's date", () => {
    const { body, issues } = validateStockDraft(
      filled("receive", receiveFields).draft,
      target,
      today
    );
    expect(issues).toEqual([]);
    expect(body).toEqual({
      action: "receive",
      occurredOn: today,
      quantity: 10,
      unitCost: "12.50",
    });
  });

  it("requires the unit cost and the quantity", () => {
    const issues = issuesOf(filled("receive", { quantity: "" }));
    expect(issues.map((issue) => [issue.field, issue.empty])).toEqual([
      ["quantity", true],
      ["unitCost", true],
    ]);
    expect(issues[1]?.message).toContain("obrigatório");
  });

  it("says the exact text for a zero receive quantity", () => {
    expect(
      issuesOf(filled("receive", { ...receiveFields, quantity: "0" }))[0]
        ?.message
    ).toBe("Use um número inteiro maior que zero.");
  });

  it("rejects zero, fractions and absurd quantities", () => {
    for (const quantity of ["0", "1,5", "-2", "abc"]) {
      expect(
        issuesOf(filled("receive", { ...receiveFields, quantity }))[0]
      ).toMatchObject({ empty: false, field: "quantity" });
    }
    expect(
      issuesOf(
        filled("receive", { ...receiveFields, quantity: "2147483648" })
      )[0]?.message
    ).toContain("2.147.483.647");
  });

  it("refuses a receipt that would pass the stock limit", () => {
    const state = filled(
      "receive",
      { ...receiveFields, quantity: "2147483647" },
      target
    );
    expect(issuesOf(state)[0]?.message).toContain("saldo");
  });

  it("rejects future and impossible dates", () => {
    expect(
      issuesOf(
        filled("receive", { ...receiveFields, occurredOn: "2026-10-14" })
      )[0]
    ).toMatchObject({
      field: "occurredOn",
      message: "A data não pode ser futura.",
    });
    expect(
      issuesOf(
        filled("receive", { ...receiveFields, occurredOn: "2026-02-30" })
      )[0]
    ).toMatchObject({ field: "occurredOn" });
    expect(
      issuesOf(filled("receive", { ...receiveFields, occurredOn: "" }))[0]
    ).toMatchObject({ empty: true, field: "occurredOn" });
    expect(
      validateStockDraft(
        filled("receive", { ...receiveFields, occurredOn: "2026-10-01" }).draft,
        target,
        today
      ).body
    ).toMatchObject({ occurredOn: "2026-10-01" });
  });

  it("blocks receiving into a positive balance of unknown cost", () => {
    expect(stockActionBlock("receive", unknownCostTarget)).toBe(
      "Antes de receber, informe o custo das unidades que você já tem."
    );
    expect(
      stockActionBlock("receive", { ...unknownCostTarget, quantity: 0 })
    ).toBeNull();
    expect(stockActionBlock("receive", target)).toBeNull();
    const blocked = startStockCommand("receive", unknownCostTarget, today);
    expect(reviewStock(editStockField(blocked, "quantity", "1"))).toEqual(
      editStockField(blocked, "quantity", "1")
    );
  });
});

describe("count validation", () => {
  it("sends the balance version the screen read", () => {
    expect(
      validateStockDraft(filled("count", countFields).draft, target, today).body
    ).toEqual({
      action: "count",
      expectedVersion: 3,
      occurredOn: today,
      physicalQuantity: 7,
      valuationUnitCost: null,
    });
  });

  it("accepts zero as a count and requires some quantity", () => {
    expect(
      validateStockDraft(
        filled("count", { physicalQuantity: "0" }).draft,
        target,
        today
      ).body
    ).toMatchObject({ physicalQuantity: 0 });
    expect(issuesOf(filled("count", {}))[0]).toMatchObject({
      empty: true,
      field: "physicalQuantity",
    });
  });

  it("takes a valuation only while the cost is unknown", () => {
    const known = filled("count", {
      ...countFields,
      valuationUnitCost: "9,90",
    });
    expect(validateStockDraft(known.draft, target, today).body).toMatchObject({
      valuationUnitCost: null,
    });
    const unknown = filled(
      "count",
      { ...countFields, valuationUnitCost: "9,90" },
      unknownCostTarget
    );
    expect(
      validateStockDraft(unknown.draft, unknownCostTarget, today).body
    ).toMatchObject({ valuationUnitCost: "9.90" });
  });

  it("rejects a valuation on a zero count or an unparsable one", () => {
    const zero = filled(
      "count",
      { physicalQuantity: "0", valuationUnitCost: "5" },
      unknownCostTarget
    );
    expect(issuesOf(zero)[0]).toMatchObject({
      field: "valuationUnitCost",
      message: expect.stringContaining("custo de cada unidade"),
    });
    const huge = filled(
      "count",
      { ...countFields, valuationUnitCost: "1".repeat(19) },
      unknownCostTarget
    );
    expect(issuesOf(huge)[0]).toMatchObject({
      field: "valuationUnitCost",
      message: expect.stringContaining("custo de cada unidade"),
    });
    const bad = filled(
      "count",
      { ...countFields, valuationUnitCost: "abc" },
      unknownCostTarget
    );
    expect(issuesOf(bad)[0]).toMatchObject({ field: "valuationUnitCost" });
  });
});

describe("write-off validation", () => {
  it("says the exact text for a zero write-off quantity", () => {
    expect(
      issuesOf(filled("write_off", { ...writeOffFields, quantity: "0" }))[0]
        ?.message
    ).toBe("Use um número inteiro maior que zero.");
  });

  it("needs a quantity within the balance and a structured reason", () => {
    expect(
      validateStockDraft(
        filled("write_off", writeOffFields).draft,
        target,
        today
      ).body
    ).toEqual({
      action: "write_off",
      occurredOn: today,
      quantity: 2,
      reasonCode: "damaged",
      reasonNote: null,
    });
    expect(
      issuesOf(filled("write_off", { quantity: "6", reasonCode: "lost" }))[0]
    ).toMatchObject({ empty: false, field: "quantity" });
    expect(issuesOf(filled("write_off", { quantity: "1" }))[0]).toMatchObject({
      empty: true,
      field: "reasonCode",
    });
  });

  it("requires a note for Outro and trims and limits it", () => {
    expect(
      issuesOf(filled("write_off", { quantity: "1", reasonCode: "other" }))[0]
    ).toMatchObject({ empty: true, field: "reasonNote" });
    expect(
      validateStockDraft(
        filled("write_off", {
          quantity: "1",
          reasonCode: "other",
          reasonNote: "  caixa molhada  ",
        }).draft,
        target,
        today
      ).body
    ).toMatchObject({ reasonNote: "caixa molhada" });
    const tooLong = filled("write_off", {
      quantity: "1",
      reasonCode: "damaged",
      reasonNote: "😀".repeat(501),
    });
    expect(issuesOf(tooLong)[0]).toMatchObject({ field: "reasonNote" });
    const limit = filled("write_off", {
      quantity: "1",
      reasonCode: "damaged",
      reasonNote: "😀".repeat(500),
    });
    expect(issuesOf(limit)).toEqual([]);
  });

  it("says nothing about the quantity when the balance is 0: the block notice speaks alone", () => {
    const empty = { ...target, quantity: 0 };
    const state = filled("write_off", writeOffFields, empty);
    expect(issuesOf(state)).toEqual([]);
    expect(visibleStockIssues({ ...state, showErrors: true })).toEqual([]);
    expect(validateStockDraft(state.draft, empty, today).body).toBeNull();
    expect(stockActionBlock("write_off", empty)).toBe(
      "Não há saldo para baixar: este item está com saldo 0."
    );
  });

  it("shows no field error once the balance drops to 0 after a review try without a reason", () => {
    const three = { ...target, quantity: 3 };
    const tried = reviewStock(
      filled("write_off", { quantity: "1", reasonCode: "" }, three)
    );
    expect(tried.showErrors).toBe(true);
    expect(visibleStockIssues(tried).map((found) => found.message)).toEqual([
      "Escolha o motivo da baixa.",
    ]);
    const emptied = { ...tried, target: { ...three, quantity: 0 } };
    expect(visibleStockIssues(emptied)).toEqual([]);
    const noted = editStockField(emptied, "reasonCode", "other");
    expect(visibleStockIssues(noted)).toEqual([]);
  });

  it("still refuses a write-off bigger than a balance above 0", () => {
    const three = { ...target, quantity: 3 };
    const issues = issuesOf(
      filled("write_off", { quantity: "4", reasonCode: "damaged" }, three)
    );
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      field: "quantity",
      message:
        "A baixa não pode ser maior que o saldo exibido (3). Se o saldo mudou, atualize a lista.",
    });
  });

  it("cannot start without balance", () => {
    expect(stockActionBlock("write_off", { ...target, quantity: 0 })).toContain(
      "saldo 0"
    );
    expect(stockActionBlock("write_off", target)).toBeNull();
    expect(stockActionBlock("count", { ...target, quantity: 0 })).toBeNull();
  });

  it("knows every reason label", () => {
    for (const code of [
      "damaged",
      "expired",
      "lost",
      "stolen",
      "internal_use",
      "other",
    ]) {
      expect(writeOffReasonLabel(code)).not.toBe("Motivo desconhecido");
    }
    expect(writeOffReasonLabel("nope")).toBe("Motivo desconhecido");
  });
});

describe("form flow", () => {
  it("shows format errors live and required ones only after a review try", () => {
    let state = filled("receive", { quantity: "abc" });
    expect(visibleStockIssues(state).map((issue) => issue.field)).toEqual([
      "quantity",
    ]);
    state = reviewStock(state);
    expect(state.step).toBe("editing");
    expect(state.showErrors).toBe(true);
    expect(visibleStockIssues(state).map((issue) => issue.field)).toEqual([
      "quantity",
      "unitCost",
    ]);
  });

  it("names the field in the receipt cost error", () => {
    const state = reviewStock(filled("receive", { quantity: "1" }));
    expect(
      visibleStockIssues(state).find((issue) => issue.field === "unitCost")
        ?.message
    ).toBe(
      "Informe o custo de cada unidade: ele é obrigatório em todo recebimento."
    );
  });

  it("focuses the first invalid field in the order shown", () => {
    const issues = issuesOf(
      filled("write_off", { quantity: "1", reasonCode: "other" })
    );
    expect(firstInvalidStockField("write_off", issues)).toBe("reasonNote");
    expect(firstInvalidStockField("receive", [])).toBeNull();
  });

  it("moves to confirmation only with a valid draft and can go back", () => {
    const state = confirming(filled("receive", receiveFields));
    expect(backToStockEditing(state).step).toBe("editing");
    expect(editStockField(state, "quantity", "99")).toBe(state);
  });

  it("ignores fields that do not belong to the action", () => {
    const state = startStockCommand("receive", target, today);
    expect(editStockField(state, "reasonCode", "lost")).toBe(state);
  });
});

describe("submission and idempotency", () => {
  it("builds the single command with a fresh command ID", () => {
    const createId = ids();
    const prepared = prepareStockSubmission({
      createId,
      organizationId,
      state: confirming(filled("receive", receiveFields)),
    });
    expect(prepared.ok).toBe(true);
    if (prepared.ok) {
      expect(prepared.call).toEqual({
        action: "receive",
        input: {
          commandId: "00000000-0000-4000-8000-000000000001",
          commandVersion: 1,
          occurredOn: today,
          organizationId,
          quantity: 10,
          unitCost: "12.50",
          variantId,
        },
      });
      expect(prepared.state.submission.phase).toBe("submitting");
      expect(isStockLocked(prepared.state)).toBe(true);
    }
  });

  it("sends the count with expectedVersion and an optional valuation", () => {
    const state = confirming(
      filled(
        "count",
        { ...countFields, valuationUnitCost: "4,25" },
        unknownCostTarget
      )
    );
    const prepared = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state,
    });
    expect(prepared.ok && prepared.call).toMatchObject({
      action: "count",
      input: {
        expectedVersion: 3,
        physicalQuantity: 7,
        valuationUnitCost: "4.25",
        variantId,
      },
    });
  });

  it("sends the write-off with the structured reason and note", () => {
    const prepared = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(
        filled("write_off", {
          quantity: "2",
          reasonCode: "other",
          reasonNote: " caixa molhada ",
        })
      ),
    });
    expect(prepared.ok && prepared.call).toMatchObject({
      action: "write_off",
      input: {
        quantity: 2,
        reasonCode: "other",
        reasonNote: "caixa molhada",
      },
    });
  });

  it("refuses to start from editing, while in flight or after success", () => {
    const editing = filled("receive", receiveFields);
    expect(
      prepareStockSubmission({
        createId: ids(),
        organizationId,
        state: editing,
      }).ok
    ).toBe(false);
    const first = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(editing),
    });
    expect(first.ok).toBe(true);
    expect(
      prepareStockSubmission({
        createId: ids(),
        organizationId,
        state: first.state,
      }).ok
    ).toBe(false);
  });

  it("reuses the command ID for an identical repeat and renews it after an edit", () => {
    const createId = ids();
    const first = prepareStockSubmission({
      createId,
      organizationId,
      state: confirming(filled("write_off", writeOffFields)),
    });
    if (!first.ok) {
      throw new Error("expected a prepared command");
    }
    // A definite failure that is not about the command ID keeps the attempt.
    const failed = stockFailed(first.state, {
      code: "CONFLICT",
      data: { reason: "insufficient_stock" },
    });
    expect(failed.step).toBe("editing");
    const repeat = prepareStockSubmission({
      createId,
      organizationId,
      state: confirming(failed),
    });
    expect(repeat.ok && repeat.call.input.commandId).toBe(
      first.call.input.commandId
    );
    // Editing the quantity makes a different payload: a new command ID.
    const edited = confirming(editStockField(failed, "quantity", "1"));
    const changed = prepareStockSubmission({
      createId,
      organizationId,
      state: edited,
    });
    expect(changed.ok && changed.call.input.commandId).not.toBe(
      first.call.input.commandId
    );
  });

  it("does not lock after a definite rejection and shows the reason", () => {
    const first = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("write_off", writeOffFields)),
    });
    const failed = stockFailed(first.state, {
      code: "CONFLICT",
      data: { reason: "insufficient_stock" },
    });
    expect(failed.submission).toMatchObject({
      failure: { refreshBalance: true, unknownOutcome: false },
      phase: "failed",
    });
    expect(isStockLocked(failed)).toBe(false);
    expect(canCloseStock(failed)).toBe(true);
  });

  it("says a write-off refused for balance once, on the quantity field, with the balance read now", () => {
    const first = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("write_off", writeOffFields)),
    });
    const failed = stockFailed(first.state, {
      code: "CONFLICT",
      data: { reason: "insufficient_stock" },
    });
    // the alert at the foot is for failures that are not about a field
    expect(failed.submission).toMatchObject({
      failure: { balanceRead: false, field: "quantity" },
      phase: "failed",
    });
    // no number until the balance comes back (the old one would be wrong), and if it never does
    expect(stockFieldRefusal(failed)).toEqual({
      field: "quantity",
      message: "O Polaris recusou: o saldo mudou. Reduza a quantidade.",
    });
    const read = retargetStock(failed, {
      movingAverageCost: "10.000000",
      quantity: 1,
      variantId,
      version: 9,
    });
    expect(stockFieldRefusal(read)).toEqual({
      field: "quantity",
      message: "O Polaris recusou: o saldo agora é 1. Reduza a quantidade.",
    });
    // a balance read as 0 leaves only the block notice: the field says nothing
    const empty = retargetStock(failed, {
      movingAverageCost: "10.000000",
      quantity: 0,
      variantId,
      version: 9,
    });
    expect(stockActionBlock("write_off", empty.target)).not.toBeNull();
    expect(stockFieldRefusal(empty)).toBeNull();
    // editing the quantity retires the refusal
    expect(stockFieldRefusal(editStockField(read, "quantity", "1"))).toBeNull();
    expect(
      stockFieldRefusal(editStockField(read, "reasonNote", "x"))
    ).not.toBeNull();
  });

  it("keeps the alert for a refusal that is not about a field", () => {
    const first = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("write_off", writeOffFields)),
    });
    const failed = stockFailed(first.state, { code: "FORBIDDEN" });
    expect(failed.submission).toMatchObject({
      failure: { field: null },
      phase: "failed",
    });
    expect(stockFieldRefusal(failed)).toBeNull();
  });

  it("drops the attempt when the server says the command ID was reused", () => {
    const createId = ids();
    const first = prepareStockSubmission({
      createId,
      organizationId,
      state: confirming(filled("receive", receiveFields)),
    });
    const failed = stockFailed(first.state, {
      code: "CONFLICT",
      data: { reason: "stock_command_conflict" },
    });
    expect(failed.attempt).toBeNull();
    expect(failed.submission).toMatchObject({
      failure: { message: ATTEMPT_REUSED_TEXT },
      phase: "failed",
    });
    const next = prepareStockSubmission({
      createId,
      organizationId,
      state: confirming(failed),
    });
    expect(next.ok && next.call.input.commandId).not.toBe(
      first.ok && first.call.input.commandId
    );
  });

  it("locks on an unknown outcome, retries with the same command ID, then succeeds", () => {
    const createId = ids();
    const first = prepareStockSubmission({
      createId,
      organizationId,
      state: confirming(filled("receive", receiveFields)),
    });
    if (!first.ok) {
      throw new Error("expected a prepared command");
    }
    const locked = stockFailed(first.state, new TypeError("Failed to fetch"));
    expect(locked.submission.phase).toBe("locked");
    expect(canCloseStock(locked)).toBe(false);
    expect(editStockField(locked, "quantity", "1")).toBe(locked);
    expect(stockSubmitLabel(locked)).toBe("Tentar novamente");

    const retry = prepareStockSubmission({
      createId,
      organizationId,
      state: locked,
    });
    expect(retry.ok && retry.call.input.commandId).toBe(
      first.call.input.commandId
    );
    expect(retry.state.submission.phase).toBe("submitting");
  });

  it("treats a 5xx like an unknown outcome", () => {
    const first = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("write_off", writeOffFields)),
    });
    expect(
      stockFailed(first.state, { code: "SERVICE_UNAVAILABLE" }).submission.phase
    ).toBe("locked");
    expect(
      stockFailed(first.state, { code: "INTERNAL_SERVER_ERROR" }).submission
        .phase
    ).toBe("locked");
  });

  it("discards a locked attempt only after a second, explicit confirmation", () => {
    const first = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("receive", receiveFields)),
    });
    const locked = stockFailed(first.state, new TypeError("offline"));
    expect(discardLockedStock(locked)).toBeNull();
    const asking = requestDiscardStock(locked);
    expect(asking.submission).toMatchObject({ confirmingDiscard: true });
    expect(cancelDiscardStock(asking).submission).toMatchObject({
      confirmingDiscard: false,
    });
    const fresh = discardLockedStock(asking);
    expect(fresh).not.toBeNull();
    expect(fresh?.attempt).toBeNull();
    expect(fresh?.draft).toMatchObject({ quantity: "1" });
    expect(fresh?.submission.phase).toBe("idle");
  });

  it("records the balance the server returned and describes each result", () => {
    const run = (action: StockAction, fields: Record<string, string>) => {
      const prepared = prepareStockSubmission({
        createId: ids(),
        organizationId,
        state: confirming(filled(action, fields)),
      });
      if (!prepared.ok) {
        throw new Error("expected a prepared command");
      }
      return prepared.state;
    };
    const result = (quantity: number, replayed = false): StockResult => ({
      balance: {
        movingAverageCost: "11.000000",
        quantity,
        variantId,
        version: 4,
      },
      replayed,
    });

    const received = stockSucceeded(run("receive", receiveFields), result(15));
    expect(received.submission).toMatchObject({
      message: "Recebimento registrado.",
      phase: "success",
      replayed: false,
    });
    expect(received.submission).toMatchObject({
      balance: expect.objectContaining({ movingAverageCost: "11.000000" }),
    });
    const fractional = stockSucceeded(run("receive", receiveFields), {
      ...result(23),
      balance: { ...result(23).balance, movingAverageCost: "19.391304" },
    });
    expect(fractional.submission).toMatchObject({
      balance: expect.objectContaining({ movingAverageCost: "19.391304" }),
      message: "Recebimento registrado.",
    });
    expect(received.target).toMatchObject({ quantity: 15, version: 4 });
    expect(received.attempt).toBeNull();
    expect(canCloseStock(received)).toBe(true);
    expect(isStockLocked(received)).toBe(true);

    expect(
      stockSucceeded(run("count", countFields), result(7)).submission
    ).toMatchObject({ message: "Contagem registrada (+2 unidades)." });
    expect(
      stockSucceeded(run("count", { physicalQuantity: "5" }), result(5))
        .submission
    ).toMatchObject({ message: "Contagem registrada, sem diferença." });
    expect(
      stockSucceeded(run("write_off", writeOffFields), result(3)).submission
    ).toMatchObject({ message: "Baixa registrada." });
    expect(
      stockSucceeded(run("receive", receiveFields), result(15, true)).submission
    ).toMatchObject({
      message:
        "Este mesmo pedido já tinha sido registrado. Nada foi duplicado.",
      replayed: true,
    });
  });

  it("says the balance and the average cost once: the message tells only what the action did", () => {
    const base = filled("receive", receiveFields);
    const balance = {
      movingAverageCost: "11.000000",
      quantity: 15,
      variantId: target.variantId,
      version: 4,
    };
    const messages = (
      ["receive", "count", "write_off", "cost"] as const
    ).flatMap((action) =>
      [false, true].map(
        (replayed) =>
          stockSucceeded({ ...base, action }, { balance, replayed }).submission
      )
    );
    expect(messages).toHaveLength(8);
    for (const submission of messages) {
      expect(submission).toMatchObject({ phase: "success" });
      const message = "message" in submission ? submission.message : "";
      expect(message).not.toMatch(BALANCE_WORD);
      expect(message).not.toMatch(AVERAGE_COST_WORDS);
      expect(message).not.toContain("R$");
      expect(message).not.toMatch(BALANCE_NUMBER);
    }
  });

  it("applies a fresher balance to the target without losing the draft", () => {
    const state = confirming(filled("write_off", writeOffFields));
    const next = retargetStock(state, {
      movingAverageCost: "10.000000",
      quantity: 1,
      variantId,
      version: 9,
    });
    expect(next.target).toMatchObject({ quantity: 1, version: 9 });
    expect(next.draft).toEqual(state.draft);
    expect(next.step).toBe("editing");
    expect(
      retargetStock(state, {
        movingAverageCost: null,
        quantity: 1,
        variantId: "other",
        version: 1,
      })
    ).toBe(state);
  });
});

describe("mapStockError", () => {
  const cases: [
    string,
    string,
    string,
    Partial<ReturnType<typeof mapStockError>>,
  ][] = [
    [
      "CONFLICT",
      "insufficient_stock",
      "O Polaris recusou: o saldo mudou. Reduza a quantidade.",
      { field: "quantity", refreshBalance: true },
    ],
    ["CONFLICT", "inventory_quantity_limit", "2.147.483.647", {}],
    [
      "CONFLICT",
      "inventory_cost_unavailable",
      "informe o custo",
      { refreshBalance: true },
    ],
    [
      "CONFLICT",
      "stock_command_conflict",
      "outro conteúdo",
      { discardAttempt: true },
    ],
    [
      "CONFLICT",
      "inventory_version_conflict",
      "saldo mudou",
      { discardAttempt: true, refreshBalance: true },
    ],
    ["CONFLICT", "product_deleted", "removido", { reloadList: true }],
    [
      "NOT_FOUND",
      "inventory_variant_not_found",
      "não existe mais",
      { reloadList: true },
    ],
    [
      "NOT_FOUND",
      "product_variant_not_found",
      "não existe mais",
      { reloadList: true },
    ],
    ["NOT_FOUND", "product_not_found", "não existe mais", { reloadList: true }],
    ["BAD_REQUEST", "invalid_unit_cost", "custo de cada unidade em reais", {}],
    [
      "BAD_REQUEST",
      "inventory_cost_limit",
      "custo de cada unidade pode ir até R$ 999.999.999.999.999.999.",
      {},
    ],
    ["BAD_REQUEST", "invalid_inventory_count_input", "O custo só vale", {}],
    ["BAD_REQUEST", "invalid_receive_stock_input", "validação", {}],
    ["BAD_REQUEST", "invalid_write_off_stock_input", "validação", {}],
    ["BAD_REQUEST", "invalid_stock_movement", "validação", {}],
    [
      "BAD_REQUEST",
      "unsupported_receive_stock_command_version",
      "Recarregue",
      {},
    ],
    [
      "BAD_REQUEST",
      "unsupported_inventory_count_command_version",
      "Recarregue",
      {},
    ],
    [
      "BAD_REQUEST",
      "unsupported_write_off_stock_command_version",
      "Recarregue",
      {},
    ],
  ];

  it.each(cases)(
    "%s / %s answers in Portuguese and never locks",
    (code, reason, text, flags) => {
      const failure = mapStockError("receive", { code, data: { reason } });
      expect(failure.message).toContain(text);
      expect(failure.reason).toBe(reason);
      expect(failure.unknownOutcome).toBe(false);
      expect(failure).toMatchObject(flags);
    }
  );

  it("falls back to the oRPC code when there is no known reason", () => {
    expect(mapStockError("count", { code: "UNAUTHORIZED" }).message).toBe(
      "O movimento de estoque não foi registrado."
    );
    expect(mapStockError("count", { code: "FORBIDDEN" }).message).toContain(
      "permissão"
    );
    expect(mapStockError("count", { code: "BAD_REQUEST" }).message).toContain(
      "recusou"
    );
    expect(mapStockError("count", { code: "NOT_FOUND" })).toMatchObject({
      reloadList: true,
    });
    expect(
      mapStockError("count", { code: "CONFLICT", data: { reason: "x_new" } })
    ).toMatchObject({ reason: "x_new", refreshBalance: true });
  });

  it("answers a 413 as not done and keeps editing open", () => {
    const failure = mapStockError("receive", { code: "PAYLOAD_TOO_LARGE" });
    expect(failure.message).toContain("não foi registrado");
    expect(failure.unknownOutcome).toBe(false);
    expect(failure.discardAttempt).toBe(false);
  });

  it("only trusts the reason of a 400, 404 or 409", () => {
    expect(
      mapStockError("count", {
        code: "FORBIDDEN",
        data: { reason: "insufficient_stock" },
      }).reason
    ).toBeNull();
  });

  it("says Polaris, not the server, in the validation, version and unknown-outcome refusals", () => {
    expect(mapStockError("count", { code: "BAD_REQUEST" }).message).toBe(
      "O Polaris recusou os dados na validação. Revise quantidade, data e demais campos."
    );
    expect(
      mapStockError("receive", {
        code: "BAD_REQUEST",
        data: { reason: "unsupported_receive_stock_command_version" },
      }).message
    ).toBe(
      "Esta versão da tela não é compatível com o Polaris. Recarregue a página."
    );
    expect(mapStockError("receive", new TypeError("x")).message).toBe(
      "Não foi possível confirmar se o recebimento foi registrado. A tentativa ficou bloqueada para edição. Use “Tentar novamente”: o mesmo pedido é reenviado e o Polaris não duplica o movimento. Se sair desta tela, confira o estoque antes de lançar de novo."
    );
  });

  it("names the operation when the outcome is unknown", () => {
    expect(mapStockError("receive", new TypeError("x"))).toMatchObject({
      message: expect.stringContaining("o recebimento foi registrado"),
      unknownOutcome: true,
    });
    expect(
      mapStockError("count", { code: "INTERNAL_SERVER_ERROR" }).message
    ).toContain("a contagem foi registrada");
    expect(mapStockError("write_off", { code: "TIMEOUT" }).message).toContain(
      "a baixa foi registrada"
    );
  });

  it.each<[StockAction, string]>([
    ["cost", "o custo foi registrado"],
    ["receive", "o recebimento foi registrado"],
    ["count", "a contagem foi registrada"],
    ["write_off", "a baixa foi registrada"],
  ])("agrees the unknown outcome of %s with its noun", (action, clause) => {
    expect(mapStockError(action, new TypeError("x")).message).toBe(
      `Não foi possível confirmar se ${clause}. A tentativa ficou bloqueada para edição. Use “Tentar novamente”: o mesmo pedido é reenviado e o Polaris não duplica o movimento. Se sair desta tela, confira o estoque antes de lançar de novo.`
    );
  });
});

describe("summaries", () => {
  const nonRoundCosts: [string, string][] = [
    ["19.391304", "R$ 19,39"],
    ["19.395", "R$ 19,40"],
    ["17", "R$ 17,00"],
  ];

  it("shows every unit cost to the centavo, half-up, while the body keeps six places", () => {
    const receive = validateStockDraft(
      filled("receive", { ...receiveFields, unitCost: "19,391304" }).draft,
      target,
      today
    ).body;
    const count = validateStockDraft(
      filled(
        "count",
        { ...countFields, valuationUnitCost: "19,391304" },
        unknownCostTarget
      ).draft,
      unknownCostTarget,
      today
    ).body;
    if (receive?.action !== "receive" || count?.action !== "count") {
      throw new Error("expected receive and count bodies");
    }
    expect(receive.unitCost).toBe("19.391304");
    expect(count.valuationUnitCost).toBe("19.391304");
    const lineOf = (lines: { label: string; value: string }[], label: string) =>
      lines.find((line) => line.label === label)?.value;
    for (const [cost, shown] of nonRoundCosts) {
      const received = { ...receive, unitCost: cost };
      expect(lineOf(stockSummary(received, target), "Custo unitário")).toBe(
        shown
      );
      const counted = { ...count, valuationUnitCost: cost };
      expect(
        lineOf(
          stockSummary(counted, unknownCostTarget),
          "Custo unitário informado"
        )
      ).toBe(shown);
    }
  });

  it("shows the cost of the cost panel summary and of its result to the centavo, half-up", () => {
    const costFields = { valuationUnitCost: "12,5" };
    const state = filled("cost", costFields, unknownCostTarget);
    const { body } = validateStockDraft(state.draft, unknownCostTarget, today);
    if (body?.action !== "cost") {
      throw new Error("no cost body");
    }
    for (const [cost, shown] of nonRoundCosts) {
      expect(costSummaryText({ ...body, valuationUnitCost: cost })).toBe(
        `${shown} por unidade, para 5 unidades. Depois de confirmar, o custo não pode ser editado.`
      );
      const done = stockSucceeded(
        confirming(filled("cost", costFields, unknownCostTarget)),
        {
          balance: {
            movingAverageCost: cost,
            quantity: 5,
            variantId,
            version: 4,
          },
          replayed: false,
        }
      );
      expect(done.submission).toMatchObject({
        balance: expect.objectContaining({ movingAverageCost: cost }),
        message: "Custo informado.",
      });
    }
  });

  it("previews a receipt with the resulting balance and average cost", () => {
    const state = filled("receive", receiveFields);
    const { body } = validateStockDraft(state.draft, target, today);
    if (!body) {
      throw new Error("expected a valid body");
    }
    const lines = stockSummary(body, target);
    const byLabel = Object.fromEntries(
      lines.map((line) => [line.label, line.value])
    );
    expect(byLabel.Variante).toBe("Camiseta Polaris · Azul / M");
    expect(byLabel["Quantidade recebida"]).toBe("+10 unidades");
    expect(byLabel["Custo unitário"]).toBe("R$ 12,50");
    expect(byLabel["Data do recebimento"]).toBe("13/10/2026");
    expect(byLabel["Saldo depois"]).toBe("15 unidades (hoje 5)");
    // (5 x 10,00 + 10 x 12,50) / 15 = 11,666667 in the model; the screen shows centavos
    expect(byLabel["Custo médio previsto"]).toBe(
      "R$ 11,67, aproximado; o Polaris recalcula"
    );
  });

  it("rounds the predicted average half-up to centavos, only on display", () => {
    const tie: StockTarget = {
      ...target,
      movingAverageCost: "24.010000",
      quantity: 1,
    };
    const state = confirming(
      filled("receive", { quantity: "1", unitCost: "24,02" }, tie)
    );
    const { body } = validateStockDraft(state.draft, tie, today);
    if (body === null) {
      throw new Error("expected a valid body");
    }
    // (24,01 + 24,02) / 2 = 24,015 exactly: half-up gives 24,02
    expect(
      stockSummary(body, tie).find(
        (line) => line.label === "Custo médio previsto"
      )?.value
    ).toBe("R$ 24,02, aproximado; o Polaris recalcula");
  });

  it("previews a count with the difference and a still-unknown cost", () => {
    const state = filled("count", { physicalQuantity: "2" }, unknownCostTarget);
    const { body } = validateStockDraft(state.draft, unknownCostTarget, today);
    if (!body) {
      throw new Error("expected a valid body");
    }
    const byLabel = Object.fromEntries(
      stockSummary(body, unknownCostTarget).map((line) => [
        line.label,
        line.value,
      ])
    );
    expect(byLabel.Diferença).toBe("−3 unidades");
    expect(byLabel["Quantidade contada"]).toBe("2 unidades");
    expect(byLabel.Custo).toContain("desconhecido");
  });

  it("previews a write-off with reason, note and the balance after", () => {
    const state = filled("write_off", {
      quantity: "1",
      reasonCode: "other",
      reasonNote: "caixa molhada",
    });
    const { body } = validateStockDraft(state.draft, target, today);
    if (!body) {
      throw new Error("expected a valid body");
    }
    const byLabel = Object.fromEntries(
      stockSummary(body, target).map((line) => [line.label, line.value])
    );
    expect(byLabel["Quantidade baixada"]).toBe("−1 unidade");
    expect(byLabel.Motivo).toBe("Outro (descreva)");
    expect(byLabel.Observação).toBe("caixa molhada");
    expect(byLabel["Saldo depois"]).toBe("4 unidades (hoje 5)");
  });

  it("states the consequence of each action", () => {
    expect(stockConsequence("receive")).toBe(
      "Entra no histórico e muda o custo médio. Não dá para editar; um erro se corrige com contagem ou baixa."
    );
    expect(stockConsequence("count")).toContain("histórico");
    expect(stockConsequence("write_off")).toContain("nem cria despesa");
  });
});

describe("isStockDraftChanged (the sign that the session notice warns about)", () => {
  it("does not count a panel that was only opened (the date already says today)", () => {
    for (const action of ["receive", "count", "write_off"] as const) {
      expect(
        isStockDraftChanged(startStockCommand(action, target, today))
      ).toBe(false);
    }
  });

  it("counts a typed field, and not one put back to its start", () => {
    expect(isStockDraftChanged(filled("receive", { quantity: "10" }))).toBe(
      true
    );
    expect(
      isStockDraftChanged(filled("count", { physicalQuantity: "7" }))
    ).toBe(true);
    expect(isStockDraftChanged(filled("receive", { quantity: "1" }))).toBe(
      false
    );
    expect(isStockDraftChanged(filled("receive", { quantity: "" }))).toBe(true);
  });

  it("does not count a command that is already done", () => {
    const done = stockSucceeded(filled("receive", receiveFields), {
      balance: {
        movingAverageCost: "11.000000",
        quantity: 15,
        variantId: target.variantId,
        version: 4,
      },
      replayed: false,
    });
    expect(isStockDraftChanged(done)).toBe(false);
  });
});

describe("informing the cost of units on hand (the cost panel)", () => {
  const costFields = { valuationUnitCost: "12,5" };

  it("is a count of the balance as read, with its version and the cost (AC-2)", () => {
    const prepared = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("cost", costFields, unknownCostTarget)),
    });
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) {
      return;
    }
    expect(prepared.call).toEqual({
      action: "count",
      input: {
        commandId: "00000000-0000-4000-8000-000000000001",
        commandVersion: 1,
        expectedVersion: 3,
        occurredOn: today,
        organizationId,
        physicalQuantity: 5,
        valuationUnitCost: "12.5",
        variantId,
      },
    });
  });

  it("follows a balance read again: the quantity and the version are the new ones", () => {
    const state = retargetStock(filled("cost", costFields, unknownCostTarget), {
      movingAverageCost: null,
      quantity: 4,
      variantId,
      version: 9,
    });
    expect(
      validateStockDraft(state.draft, state.target, state.today).body
    ).toMatchObject({ expectedVersion: 9, physicalQuantity: 4 });
  });

  it("asks for the cost when the field is empty, and accepts zero (AC-4)", () => {
    const empty = reviewStock(filled("cost", {}, unknownCostTarget));
    expect(empty.step).toBe("editing");
    expect(visibleStockIssues(empty)).toEqual([
      {
        empty: true,
        field: "valuationUnitCost",
        message: "Informe o custo de cada unidade.",
      },
    ]);
    for (const [typed, sent] of [
      ["0", "0"],
      ["0,00", "0.00"],
    ] as const) {
      const zero = confirming(
        filled("cost", { valuationUnitCost: typed }, unknownCostTarget)
      );
      expect(visibleStockIssues(zero)).toEqual([]);
      const { body } = validateStockDraft(zero.draft, zero.target, zero.today);
      expect(body).toMatchObject({ action: "cost", valuationUnitCost: sent });
    }
  });

  it("sums up the cost, the units it covers and that it is final (AC-4)", () => {
    const body = (fields: Record<string, string>, forTarget: StockTarget) => {
      const state = filled("cost", fields, forTarget);
      const found = validateStockDraft(state.draft, state.target, today).body;
      if (found?.action !== "cost") {
        throw new Error("no cost body");
      }
      return found;
    };
    expect(costSummaryText(body(costFields, unknownCostTarget))).toBe(
      "R$ 12,50 por unidade, para 5 unidades. Depois de confirmar, o custo não pode ser editado."
    );
    for (const typed of ["0", "0,00"]) {
      expect(
        costSummaryText(body({ valuationUnitCost: typed }, unknownCostTarget))
      ).toBe(
        "R$ 0,00 por unidade, para 5 unidades. Depois de confirmar, o custo não pode ser editado."
      );
    }
    expect(costUnitsText(5)).toBe("Para as 5 unidades que você tem agora.");
    expect(costUnitsText(1)).toBe("Para a unidade que você tem agora.");
  });

  it("confirms with its own words and says the cost after it is saved", () => {
    const state = confirming(filled("cost", costFields, unknownCostTarget));
    expect(stockSubmitLabel(state)).toBe("Confirmar custo");
    const done = stockSucceeded(state, {
      balance: {
        movingAverageCost: "12.500000",
        quantity: 5,
        variantId,
        version: 4,
      },
      replayed: false,
    });
    expect(done.submission).toMatchObject({
      message: "Custo informado.",
      queued: false,
    });
  });

  it("is refused, not kept on the device, when the connection drops: it is never queued", () => {
    const refused = stockAwaitsConnection(
      confirming(filled("cost", costFields, unknownCostTarget))
    );
    expect(refused.submission).toMatchObject({
      failure: {
        message:
          "Sem conexão. O custo não foi gravado: confirme de novo quando a conexão voltar.",
      },
      phase: "failed",
    });
    expect(refused.step).toBe("confirming");
  });

  it("goes to the server online, is refused offline, and a locked attempt is retried on the server", () => {
    const state = confirming(filled("cost", costFields, unknownCostTarget));
    expect(stockConfirmRoute(state, false)).toBe("server");
    expect(stockConfirmRoute(state, true)).toBe("refuse");
    const count = confirming(filled("count", countFields));
    expect(stockConfirmRoute(count, true)).toBe("device");
    const locked = stockFailed(
      prepareStockSubmission({ createId: ids(), organizationId, state }).state,
      new TypeError("network")
    );
    expect(locked.submission.phase).toBe("locked");
    expect(stockConfirmRoute(locked, true)).toBe("server");
  });

  it("answers a version conflict with its own words, a fresh attempt and a new read", () => {
    const failure = mapStockError("cost", {
      code: "CONFLICT",
      data: { reason: "inventory_version_conflict" },
    });
    expect(failure).toMatchObject({
      discardAttempt: true,
      field: "valuationUnitCost",
      message:
        "O saldo mudou depois que você abriu o painel. Atualizamos o saldo: revise e confirme o custo de novo.",
      refreshBalance: true,
    });
    const sent = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("cost", costFields, unknownCostTarget)),
    });
    const failed = stockFailed(sent.state, {
      code: "CONFLICT",
      data: { reason: "inventory_version_conflict" },
    });
    expect(failed.attempt).toBeNull();
    expect(failed.step).toBe("editing");
  });

  it("answers a count version conflict with the short text, a fresh attempt and a new read", () => {
    const failure = mapStockError("count", {
      code: "CONFLICT",
      data: { reason: "inventory_version_conflict" },
    });
    expect(failure).toMatchObject({
      discardAttempt: true,
      message:
        "O saldo mudou depois que você abriu a contagem. Atualizamos o saldo: revise a quantidade contada e confirme de novo.",
      refreshBalance: true,
    });
  });

  it("opens the receipt with the quantity the link asks for, as 1 when it is not one the variant can take, and not as an edit", () => {
    const opened = startStockCommand("receive", target, today, 2);
    expect(opened.draft).toMatchObject({ quantity: "2" });
    expect(isStockDraftChanged(opened)).toBe(false);
    expect(isStockDraftChanged(editStockField(opened, "quantity", "3"))).toBe(
      true
    );
    for (const asked of [undefined, 0, -1, 1.5, Number.NaN, 2_147_483_647]) {
      expect(
        startStockCommand("receive", target, today, asked).draft
      ).toMatchObject({ quantity: "1" });
    }
    expect(
      startStockCommand("receive", target, today, 2_147_483_642).draft
    ).toMatchObject({ quantity: "2147483642" });
    expect(
      startStockCommand("write_off", target, today, 4).draft
    ).toMatchObject({ quantity: "1" });
  });

  it("starts the quantity of a receipt and of a write-off at 1, and the count empty", () => {
    expect(startStockCommand("receive", target, today).draft).toMatchObject({
      quantity: "1",
    });
    expect(startStockCommand("write_off", target, today).draft).toMatchObject({
      quantity: "1",
    });
    expect(startStockCommand("count", target, today).draft).toMatchObject({
      physicalQuantity: "",
    });
    expect(
      isStockDraftChanged(startStockCommand("write_off", target, today))
    ).toBe(false);
  });

  it("reviews a write-off of one unit with only the reason filled in", () => {
    const state = editStockField(
      startStockCommand("write_off", target, today),
      "reasonCode",
      "lost"
    );
    expect(reviewStock(state).step).toBe("confirming");
  });

  it("says the count conflict on the counted quantity, with the balance read now", () => {
    const sent = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("count", countFields)),
    });
    const failed = stockFailed(sent.state, {
      code: "CONFLICT",
      data: { reason: "inventory_version_conflict" },
    });
    expect(failed.submission).toMatchObject({
      failure: { balanceRead: false, field: "physicalQuantity" },
      phase: "failed",
    });
    expect(stockFieldRefusal(failed)).toEqual({
      field: "physicalQuantity",
      message:
        "O saldo mudou depois que você abriu a contagem. Atualizamos o saldo: revise a quantidade contada e confirme de novo.",
    });
    const read = retargetStock(failed, {
      movingAverageCost: "10.000000",
      quantity: 12,
      variantId,
      version: 9,
    });
    expect(stockFieldRefusal(read)).toEqual({
      field: "physicalQuantity",
      message:
        "O saldo no sistema mudou para 12. Confira a quantidade contada e confirme de novo.",
    });
    expect(read.step).toBe("editing");
    expect(
      stockFieldRefusal(editStockField(read, "physicalQuantity", "11"))
    ).toBeNull();
  });

  it("does not say the balance changed when a version conflict leaves it the same", () => {
    const sent = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("count", countFields)),
    });
    const failed = stockFailed(sent.state, {
      code: "CONFLICT",
      data: { reason: "inventory_version_conflict" },
    });
    const read = retargetStock(failed, {
      movingAverageCost: "10.000000",
      quantity: target.quantity,
      variantId,
      version: 9,
    });
    expect(stockFieldRefusal(read)?.message).toBe(
      `Houve outro movimento neste item. O saldo no sistema é ${target.quantity}. Confira a quantidade contada e confirme de novo.`
    );
  });

  it("says the cost conflict on the cost field, with the balance read now", () => {
    const sent = prepareStockSubmission({
      createId: ids(),
      organizationId,
      state: confirming(filled("cost", costFields, unknownCostTarget)),
    });
    const failed = stockFailed(sent.state, {
      code: "CONFLICT",
      data: { reason: "inventory_version_conflict" },
    });
    expect(stockFieldRefusal(failed)).toMatchObject({
      field: "valuationUnitCost",
    });
    const read = retargetStock(failed, {
      movingAverageCost: null,
      quantity: 12,
      variantId,
      version: 9,
    });
    expect(stockFieldRefusal(read)).toEqual({
      field: "valuationUnitCost",
      message:
        "O saldo no sistema mudou para 12. Confira o custo e confirme de novo.",
    });
    expect(stockFieldRefusal(read)?.message).not.toMatch(COST_PATH_JARGON);
  });

  it("puts the last movement in the summary of the review, and not when the device does not have it", () => {
    const { body } = validateStockDraft(
      filled("receive", receiveFields).draft,
      { ...target, updatedAt: "2026-10-14T12:00:00.000Z" },
      today
    );
    if (body === null) {
      throw new Error("the draft is valid");
    }
    const labels = (updatedAt: string | null | undefined) =>
      stockSummary(body, { ...target, updatedAt }).map((line) => line.label);
    expect(labels("2026-10-14T12:00:00.000Z")).toContain("Último movimento");
    expect(
      stockSummary(body, { ...target, updatedAt: null }).find(
        (line) => line.label === "Último movimento"
      )?.value
    ).toBe("nenhum ainda");
    expect(labels(undefined)).not.toContain("Último movimento");
  });

  it("is blocked once the cost is known, the balance is 0, or there is no connection", () => {
    expect(stockActionBlock("cost", unknownCostTarget)).toBeNull();
    expect(stockActionBlock("cost", target)).toBe(
      "Este item já tem custo: R$ 10,00 por unidade."
    );
    expect(
      stockActionBlock("cost", { ...unknownCostTarget, quantity: 0 })
    ).toBe(
      "Este item está com saldo 0. Para informar o custo, dê entrada no estoque."
    );
    expect(
      stockActionBlock("cost", { ...unknownCostTarget, costUnavailable: true })
    ).toContain("Sem conexão");
  });

  it("never says count or valuation on its path (AC-6)", () => {
    const state = confirming(filled("cost", costFields, unknownCostTarget));
    const texts = [
      stockActionBlock("receive", unknownCostTarget),
      stockSubmitLabel(state),
      stockConsequence("cost"),
      mapStockError("cost", {
        code: "CONFLICT",
        data: { reason: "inventory_version_conflict" },
      }).message,
      mapStockError("cost", {
        code: "BAD_REQUEST",
        data: { reason: "invalid_inventory_count_input" },
      }).message,
      mapStockError("cost", new TypeError("x")).message,
      mapStockError("receive", {
        code: "CONFLICT",
        data: { reason: "inventory_cost_unavailable" },
      }).message,
      ...visibleStockIssues(
        reviewStock(filled("cost", {}, unknownCostTarget))
      ).map((found) => found.message),
    ];
    for (const text of texts) {
      expect(text).not.toMatch(COST_PATH_JARGON);
    }
  });
});
