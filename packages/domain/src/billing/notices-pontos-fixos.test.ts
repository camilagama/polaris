import { describe, expect, it } from "vitest";
import type { BillingFact, BillingRecord } from "./facts";
import { noticesFor } from "./notices";

const base = new Date("2026-10-14T12:00:00.000Z");
const REF = "pol_0199f0aa-2b3c-7d4e-8f90-123456789abc";
const EVENT = "0199f0aa-2b3c-7d4e-8f90-0000000000e1";
const TEN_MINUTES = 600_000;

const trialing = (overrides: Partial<BillingRecord> = {}): BillingRecord => ({
  accessEndsAt: new Date("2026-10-21T12:00:00.000Z"),
  cancelAtPeriodEnd: false,
  cycleMonths: 1,
  lastFactAt: null,
  pendingCycleMonths: null,
  revoked: null,
  state: "trialing",
  trialConsumed: true,
  ...overrides,
});

const free = (): BillingRecord => ({
  accessEndsAt: null,
  cancelAtPeriodEnd: false,
  cycleMonths: null,
  lastFactAt: null,
  pendingCycleMonths: null,
  revoked: null,
  state: "free",
  trialConsumed: false,
});

const transitionOf = (
  before: BillingRecord,
  after: BillingRecord,
  fact: BillingFact,
  transition: Parameters<typeof noticesFor>[0]["transition"]
) =>
  noticesFor({
    after,
    before,
    eventId: EVENT,
    fact,
    now: base,
    providerRef: REF,
    refundRequestedAt: null,
    transition,
  });

describe("what one change of the record records, with the numbers written out", () => {
  it("the receipt and the cancellation wait ten minutes", () => {
    const active = trialing({ state: "active" });
    const receipt = transitionOf(
      trialing(),
      active,
      {
        cycleMonths: 1,
        occurredAt: base,
        periodEndsAt: new Date("2026-11-14T12:00:00.000Z"),
        type: "charge_succeeded",
      },
      "payment_succeeded"
    );
    const cancelled = transitionOf(
      active,
      { ...active, cancelAtPeriodEnd: true },
      { occurredAt: base, type: "subscription_cancelled" },
      null
    );

    expect(receipt.map((mark) => mark.dueAt.getTime())).toEqual([
      base.getTime() + TEN_MINUTES,
    ]);
    expect(cancelled.map((mark) => mark.dueAt.getTime())).toEqual([
      base.getTime() + TEN_MINUTES,
    ]);
  });

  it("the trial that was already running does not start again", () => {
    const ready: BillingFact = {
      cycleMonths: 1,
      occurredAt: base,
      type: "trial_method_ready",
    };

    expect(
      transitionOf(trialing(), trialing(), ready, "renewal_ready")
    ).toEqual([]);
    expect(
      transitionOf(free(), trialing(), ready, "renewal_ready").map(
        (mark) => mark.kind
      )
    ).toEqual(["trial_started"]);
  });

  it("a renewal that was already cancelled is not told as cancelled again", () => {
    const active = trialing({ state: "active" });
    const cancelled = { ...active, cancelAtPeriodEnd: true };
    const fact: BillingFact = {
      occurredAt: base,
      type: "subscription_cancelled",
    };

    expect(transitionOf(cancelled, cancelled, fact, null)).toEqual([]);
    expect(
      transitionOf(active, cancelled, fact, null).map((mark) => mark.kind)
    ).toEqual(["renewal_cancelled"]);
  });
});
