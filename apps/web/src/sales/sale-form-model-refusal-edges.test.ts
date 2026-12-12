import type { InventoryBalanceReadModel } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  attemptAfterFailure,
  describePartRefusal,
  describeStockRefusal,
  failSubmission,
  idleSubmission,
  type Loadable,
  type SaleAttempt,
  type SubmissionState,
} from "./sale-form-model";

const attempt: SaleAttempt = {
  commandId: "33333333-3333-4333-8333-333333333333",
  occurredAt: "2026-10-14T12:00:00.000Z",
  recordedAt: "2026-10-14T12:00:00.000Z",
  signature: "sig",
};

function failed(
  changes: { discardAttempt?: boolean; part?: number } = {}
): SubmissionState {
  const state = failSubmission({ code: "BAD_REQUEST" }, []);
  if (state.phase !== "failed") {
    throw new Error("a 400 is a definite failure");
  }
  return { ...state, failure: { ...state.failure, ...changes } };
}

function locked(changes: { discardAttempt?: boolean }): SubmissionState {
  const state = failSubmission(new TypeError("Failed to fetch"), []);
  if (state.phase !== "locked") {
    throw new Error("a network failure locks the sale");
  }
  return { ...state, failure: { ...state.failure, ...changes } };
}

describe("a refusal that names the part of a sale paid in parts", () => {
  it.each([
    ["a sale sent in one part", 0, 1],
    ["a part beyond the parts that were sent", 2, 2],
  ])("leaves the message alone for %s", (_label, part, partsSent) => {
    const state = failed({ part });

    expect(describePartRefusal(state, partsSent)).toBe(state);
  });
});

describe("whether the attempt is kept after a failure", () => {
  it.each([
    ["a refusal", failed({ discardAttempt: true })],
    ["a failure with an unknown outcome", locked({ discardAttempt: true })],
  ])("is dropped after %s that asks for a fresh attempt", (_label, state) => {
    expect(attemptAfterFailure(state, attempt)).toBeNull();
  });

  it("is kept when nothing failed", () => {
    expect(attemptAfterFailure(idleSubmission, attempt)).toBe(attempt);
  });
});

function ready(
  variantId: string,
  quantity: number
): Loadable<InventoryBalanceReadModel> {
  return {
    status: "ready",
    value: { movingAverageCost: null, quantity, variantId, version: 1 },
  };
}

describe("the refusal for stock that names the lines that lack it", () => {
  it("lists three lines whole, with no 'and more' after them", () => {
    const refused = failSubmission(
      { code: "CONFLICT", data: { reason: "insufficient_stock" } },
      []
    );

    const described = describeStockRefusal(refused, {
      canAdjustStock: true,
      items: [
        { quantity: 5, variantId: "v1" },
        { quantity: 5, variantId: "v2" },
        { quantity: 5, variantId: "v3" },
      ],
      labels: new Map([
        ["v1", "Camiseta"],
        ["v2", "Meia"],
        ["v3", "Boné"],
      ]),
      stock: { v1: ready("v1", 1), v2: ready("v2", 2), v3: ready("v3", 0) },
    });

    expect(described.phase === "failed" && described.failure.message).toBe(
      "A venda não foi registrada: falta estoque em 3 variantes. Camiseta (pediu 5, saldo 1), Meia (pediu 5, saldo 2) e Boné (pediu 5, saldo 0)."
    );
  });
});
