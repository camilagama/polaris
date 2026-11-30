import { describe, expect, it } from "vitest";
import {
  editStockField,
  mapStockError,
  prepareStockSubmission,
  reviewStock,
  type StockAction,
  type StockCommandState,
  startStockCommand,
  stockFailed,
} from "./stock-command-model";
import type { StockTarget } from "./stock-target";

const organizationId = "7b9c212a-f90b-4e05-9e9a-0c0eb1c9c9b0";
const variantId = "0199c2d0-0000-7000-8000-000000000002";
const today = "2026-10-13";

const unknownCostTarget: StockTarget = {
  archived: false,
  movingAverageCost: null,
  productName: "Camiseta Polaris",
  quantity: 5,
  variantId,
  variantText: "Azul / M",
  version: 3,
};

const countRefusal = {
  code: "BAD_REQUEST",
  data: { reason: "invalid_inventory_count_input" },
};

const costRefusalMessage =
  "O servidor não aceitou o custo: esta variante já tem custo ou está sem saldo. Atualizamos o saldo.";
const countRefusalMessage =
  "A contagem foi recusada. O custo só vale com saldo sem custo conhecido e quantidade contada maior que zero.";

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
  forTarget: StockTarget
): StockCommandState {
  let state = startStockCommand(action, forTarget, today);
  for (const [field, value] of Object.entries(fields)) {
    state = editStockField(state, field as never, value);
  }
  return state;
}

function confirming(state: StockCommandState): StockCommandState {
  const reviewed = reviewStock(state);
  expect(reviewed.step).toBe("confirming");
  return reviewed;
}

describe("the cost panel when the server refuses its count", () => {
  it("says the cost in its own words, drops the attempt and reads the balance again", () => {
    expect(mapStockError("cost", countRefusal)).toEqual({
      balanceMoved: false,
      balanceRead: false,
      discardAttempt: true,
      field: null,
      message: costRefusalMessage,
      reason: "invalid_inventory_count_input",
      refreshBalance: true,
      reloadList: false,
      unknownOutcome: false,
    });
  });

  it.each(["count", "receive", "write_off"] as const)(
    "keeps the count words for %s, with the same attempt and no new read",
    (action) => {
      expect(mapStockError(action, countRefusal)).toEqual({
        balanceMoved: false,
        balanceRead: false,
        discardAttempt: false,
        field: null,
        message: countRefusalMessage,
        reason: "invalid_inventory_count_input",
        refreshBalance: false,
        reloadList: false,
        unknownOutcome: false,
      });
    }
  );

  it.each([
    ["the same cost", "12,5"],
    ["an edited cost", "13"],
  ])(
    "reopens editing without an attempt and confirms %s with a new id",
    (_label, cost) => {
      const createId = ids();
      const first = prepareStockSubmission({
        createId,
        organizationId,
        state: confirming(
          filled("cost", { valuationUnitCost: "12,5" }, unknownCostTarget)
        ),
      });
      if (!first.ok) {
        throw new Error("the first confirmation was not prepared");
      }
      const failed = stockFailed(first.state, countRefusal);
      expect(failed.step).toBe("editing");
      expect(failed.attempt).toBeNull();
      expect(failed.submission).toMatchObject({
        failure: { message: costRefusalMessage, refreshBalance: true },
        phase: "failed",
      });
      const second = prepareStockSubmission({
        createId,
        organizationId,
        state: confirming(editStockField(failed, "valuationUnitCost", cost)),
      });
      if (!second.ok) {
        throw new Error("the second confirmation was not prepared");
      }
      expect(second.call.input.commandId).not.toBe(first.call.input.commandId);
    }
  );
});
