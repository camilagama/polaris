import type { BillingPlanView } from "@polaris/contracts";
import { describe, expect, it } from "vitest";
import {
  cancelHint,
  commandRefusal,
  REASON_MAX,
  reasonOf,
  refundRequestedText,
} from "./subscription-commands-model";

function plan(overrides: Partial<BillingPlanView> = {}): BillingPlanView {
  return {
    accessEndsAt: "2026-11-24T03:00:00.000Z",
    cycleMonths: 1,
    kept: { historyMonths: 3, products: 18, sales: 47 },
    limits: { goals: 3, images: 5000, variants: 2000 },
    method: "card",
    nextCharge: { amount: "24.90", cycleMonths: 1, on: "2026-11-23" },
    offer: { methods: ["card"], prices: [] },
    recovery: null,
    refund: null,
    refundPending: false,
    refundWindowEndedOn: null,
    renewalCancelled: false,
    resubscribeFrom: null,
    state: "active",
    trialAvailable: false,
    usage: { goals: 1, images: 12, variants: 38 },
    ...overrides,
  };
}

const UNKNOWN_REFUSAL = {
  code: "CONFLICT",
  data: { reason: "something_new" },
  status: 409,
};

describe("the line under the cancel button when the plan has a date", () => {
  it("names the date only in grace, and says what was paid for in the other states", () => {
    const withoutDate = cancelHint(
      plan({ accessEndsAt: null, state: "grace" })
    );
    expect(cancelHint(plan({ state: "active" }))).toBe(withoutDate);
    expect(cancelHint(plan({ state: "grace" }))).toContain("23/11/2026");
  });
});

describe("the reason that is sent with the cancellation", () => {
  it("is trimmed before it is cut, so the spaces in front do not take room from the text", () => {
    expect(reasonOf(`  ${"x".repeat(REASON_MAX + 100)}`)).toBe(
      "x".repeat(REASON_MAX)
    );
  });

  it("is trimmed after it is cut, so it does not end in the space the cut left", () => {
    expect(reasonOf(`${"x".repeat(REASON_MAX - 1)} yy`)).toBe(
      "x".repeat(REASON_MAX - 1)
    );
  });
});

describe("what the screen says once the refund is asked", () => {
  it("says it is confirmed only for a plan that is back on the Free and has nothing pending", () => {
    const asked = refundRequestedText("24.90", plan({ state: "active" }));
    const confirmed = refundRequestedText(
      "24.90",
      plan({ state: "free_over_limit" })
    );
    expect(asked).toContain("Pedimos o reembolso");
    expect(confirmed).toContain("Reembolso confirmado");
    expect(
      refundRequestedText(
        "24.90",
        plan({ refundPending: true, state: "free_over_limit" })
      )
    ).toContain("Pedimos o reembolso");
  });
});

describe("what the screen does after a command is refused", () => {
  it("does not read the plan again when the connection was cut: nothing reached the server", () => {
    expect(
      commandRefusal("cancel", new TypeError("Failed to fetch"))
    ).toMatchObject({ reread: false, retry: true });
  });

  it("reads the plan again and offers no retry when the reason is not one it knows", () => {
    expect(commandRefusal("cancel", UNKNOWN_REFUSAL)).toMatchObject({
      reread: true,
      retry: false,
    });
  });
});
