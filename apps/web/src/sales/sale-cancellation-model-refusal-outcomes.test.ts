import { describe, expect, it } from "vitest";
import {
  cancelFailed,
  initialCancelState,
  mapCancelError,
} from "./sale-cancellation-model";
import { SALE_NOT_FOUND_TEXT } from "./sale-form-model";

describe("a cancellation refused because the sale is not found, with its reason", () => {
  it("says where to find the sale and does not ask for a reload, since the sale is not there", () => {
    const failure = mapCancelError({
      code: "NOT_FOUND",
      data: { reason: "sale_not_found" },
    });
    expect(failure.message).toBe(SALE_NOT_FOUND_TEXT);
    expect(failure.reason).toBe("sale_not_found");
    expect(failure.reloadDetail).toBe(false);
    expect(failure.discardAttempt).toBe(false);
    expect(failure.unknownOutcome).toBe(false);
  });

  it("asks for a reload when the refusal has no reason of its own", () => {
    expect(mapCancelError({ code: "NOT_FOUND" }).reloadDetail).toBe(true);
  });
});

describe("which refusals of a cancellation drop the attempt", () => {
  it.each([
    ["sale_already_cancelled", "CONFLICT"],
    ["sale_has_returns", "CONFLICT"],
    ["sale_product_unavailable", "CONFLICT"],
    ["product_deleted", "CONFLICT"],
    ["invalid_sale_cancellation", "BAD_REQUEST"],
  ])(
    "%s keeps the same attempt, so a retry stays the same command",
    (reason, code) => {
      const failure = mapCancelError({ code, data: { reason } });
      expect(failure.reason).toBe(reason);
      expect(failure.discardAttempt).toBe(false);
      const state = {
        ...initialCancelState(),
        attempt: { commandId: "c1", signature: "s" },
        step: "confirming" as const,
        submission: { phase: "submitting" as const },
      };
      expect(cancelFailed(state, { code, data: { reason } }).attempt).toEqual({
        commandId: "c1",
        signature: "s",
      });
    }
  );

  it("sale_cancellation_command_conflict drops the attempt, so the next confirm gets a fresh command", () => {
    const error = {
      code: "CONFLICT",
      data: { reason: "sale_cancellation_command_conflict" },
    };
    expect(mapCancelError(error).discardAttempt).toBe(true);
    const state = {
      ...initialCancelState(),
      attempt: { commandId: "c1", signature: "s" },
      step: "confirming" as const,
      submission: { phase: "submitting" as const },
    };
    expect(cancelFailed(state, error).attempt).toBeNull();
  });
});
